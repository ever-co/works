import { Logger } from '@nestjs/common';
import {
    eventSourceFailureLeavesAPart,
    eventSourceUnreadPartNeedsAttention,
    readEventSourceFailure,
    readEventSourceUnreadParts,
    type IngestedEventEnvelope,
} from '@ever-works/contracts';
import {
    eventSourcePartStart,
    type EventSourcePullInput,
    type EventSourcePullResult,
} from '@ever-works/plugin';
import type { UserPluginRepository } from '../../plugins/repositories/user-plugin.repository';
import type { PluginRegistryService } from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import type { EventIngestService } from '../event-ingest.service';
import { EventSourcePullService } from '../event-source-pull.service';
import type { IngestCursorRepository, SaveIngestCursorData } from '../ingest-cursor.repository';

const PLUGIN = 'calendar-connector';
const USER = 'mara';
const START = Date.parse('2026-12-17T08:00:00.000Z');
const MINUTE = 60_000;

const notAllowed = Object.assign(new Error('mara@example.com may not see it'), { status: 403 });

const minute = (nr: number) => new Date(START + nr * MINUTE).toISOString();

/** Reads one calendar per page, in the order of the settings. */
class Calendars {
    names = ['team', 'sales', 'support'];
    readonly closed = new Map<string, Error>();
    readonly titles = new Map<string, string>();
    /** Set for a connector that names the start of the sweep although it was told an earlier one. */
    namesSweepStart = false;
    /** The next answer of this calendar comes when `release` is called. */
    slow: { calendar: string; release: () => void } | null = null;
    readonly asked: Array<{ calendar: string; since: string; backfill: boolean }> = [];
    private readonly entries: Array<{ calendar: string; at: string }> = [];

    /** One event in every calendar. */
    addEverywhere(at: string): void {
        for (const calendar of this.names) {
            this.entries.push({ calendar, at });
        }
    }

    readonly pullEvents = async (input: EventSourcePullInput): Promise<EventSourcePullResult> => {
        const isFirstRead = Date.parse(input.since) === 0;
        const sweep = input.cursor
            ? JSON.parse(input.cursor)
            : { index: 0, since: isFirstRead ? minute(0) : input.since, backfill: isFirstRead };
        const calendar = this.names[sweep.index];
        const start = eventSourcePartStart(input, calendar, {
            since: sweep.since,
            backfill: sweep.backfill,
        });
        this.asked.push({ calendar, ...start });
        await this.waitWhenSlow(calendar);

        const index = sweep.index + 1;
        const nextCursor =
            index < this.names.length ? JSON.stringify({ ...sweep, index }) : undefined;
        const error = this.closed.get(calendar);
        if (error) {
            const named = this.namesSweepStart
                ? { since: sweep.since, backfill: sweep.backfill }
                : start;
            return {
                events: [],
                nextCursor,
                failedParts: [
                    { part: calendar, name: this.titles.get(calendar), start: named, error },
                ],
            };
        }
        const events = this.entries
            .filter((entry) => entry.calendar === calendar && entry.at >= start.since)
            .map((entry) => `${entry.calendar} ${entry.at}`);
        return { events: events as unknown as IngestedEventEnvelope[], nextCursor };
    };

    private async waitWhenSlow(calendar: string): Promise<void> {
        const { slow } = this;
        if (slow?.calendar !== calendar) return;
        this.slow = null;
        await new Promise<void>((resolve) => {
            slow.release = resolve;
        });
    }
}

describe('a part of an event source that cannot be read', () => {
    let calendars: Calendars;
    let service: EventSourcePullService;
    let metadata: Record<string, unknown>;
    let cursor: SaveIngestCursorData | null;
    let taken: Set<string>;
    let changeMetadata: jest.Mock;

    beforeEach(() => {
        jest.useFakeTimers({ now: START });
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
        calendars = new Calendars();
        metadata = { version: 1 };
        cursor = null;
        taken = new Set();
        changeMetadata = jest.fn(async (_userId, _pluginId, change) => {
            metadata = change(metadata);
        });
        const ingest = async (_userId: string, events: unknown[]) => {
            for (const event of events) taken.add(String(event));
            return { inserted: events.length, duplicates: 0, rejected: 0, filtered: 0 };
        };
        service = new EventSourcePullService(
            { ingest } as unknown as EventIngestService,
            {
                findByUserAndPlugin: async () => cursor,
                save: async (row: SaveIngestCursorData) => {
                    cursor = row;
                },
            } as unknown as IngestCursorRepository,
            {
                getByCapability: () => [
                    {
                        plugin: { id: PLUGIN, pullEvents: calendars.pullEvents },
                        state: 'loaded',
                    },
                ],
                isPluginEnabledForScope: async () => true,
            } as unknown as PluginRegistryService,
            { getSettings: async () => ({}) } as unknown as PluginSettingsService,
            {
                findByPlugin: async () => [
                    { userId: USER, pluginId: PLUGIN, enabled: true, metadata },
                ],
                changeMetadata,
            } as unknown as UserPluginRepository,
        );
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    const unreadParts = () => readEventSourceUnreadParts(metadata);

    const pullAtMinute = async (nr: number, pages?: number) => {
        jest.setSystemTime(START + nr * MINUTE);
        await service.pullSources(pages);
    };

    it('does not stop the parts after it, and is named', async () => {
        calendars.closed.set('sales', notAllowed);
        calendars.addEverywhere(minute(1));

        await pullAtMinute(5);

        expect([...taken]).toEqual([`team ${minute(1)}`, `support ${minute(1)}`]);
        expect(unreadParts()).toMatchObject([{ part: 'sales', reason: 'permission_missing' }]);
        expect(readEventSourceFailure(metadata)).toBeNull();
    });

    it('is read from where it stopped once it can be read, and then forgotten', async () => {
        await pullAtMinute(0);
        calendars.closed.set('sales', notAllowed);
        for (const nr of [5, 10, 15]) {
            calendars.addEverywhere(minute(nr - 1));
            await pullAtMinute(nr);
        }
        const missed = unreadParts();
        calendars.closed.clear();

        await pullAtMinute(20);

        expect(missed).toMatchObject([
            { part: 'sales', count: 3, start: { since: minute(0), backfill: false } },
        ]);
        const ofSales = [...taken].filter((event) => event.startsWith('sales'));
        expect(ofSales).toEqual([4, 9, 14].map((nr) => `sales ${minute(nr)}`));
        expect(metadata).toEqual({ version: 1 });

        await pullAtMinute(25);
        const asked = calendars.asked.filter(({ calendar }) => calendar === 'sales');
        expect(asked.at(-1)!.since).toBe(minute(20));
    });

    it('keeps the name the service gave it, also when it gives none the next time', async () => {
        calendars.closed.set('sales', notAllowed);
        await pullAtMinute(5);
        expect(unreadParts()[0]).not.toHaveProperty('name');

        calendars.titles.set('sales', 'Sales team');
        await pullAtMinute(10);
        calendars.titles.clear();
        await pullAtMinute(15);

        expect(unreadParts()).toMatchObject([{ part: 'sales', name: 'Sales team', count: 3 }]);
    });

    it('is asked again first when the service has had enough questions', async () => {
        calendars.closed.set('sales', Object.assign(new Error('slow down'), { status: 429 }));
        calendars.addEverywhere(minute(1));

        await pullAtMinute(5);
        expect([...taken]).toEqual([`team ${minute(1)}`]);
        expect(readEventSourceFailure(metadata)).toBeNull();

        calendars.closed.clear();
        calendars.asked.length = 0;
        await pullAtMinute(10);

        expect(calendars.asked.map(({ calendar }) => calendar)).toEqual(['sales', 'support']);
        expect(unreadParts()).toEqual([]);
    });

    it('is a failure when the service has had enough questions from the start', async () => {
        calendars.closed.set('team', Object.assign(new Error('slow down'), { status: 429 }));
        await pullAtMinute(5);
        expect(readEventSourceFailure(metadata)).toMatchObject({ reason: 'rate_limited' });
    });

    it('keeps the start and the day of its first failure', async () => {
        calendars.namesSweepStart = true;
        await pullAtMinute(0);
        calendars.closed.set('sales', notAllowed);

        for (const nr of [5, 10, 15]) await pullAtMinute(nr);

        expect(unreadParts()).toMatchObject([
            {
                part: 'sales',
                start: { since: minute(0), backfill: false },
                firstFailedAt: minute(5),
                lastFailedAt: minute(15),
            },
        ]);
    });

    it('does not make the pull ask again for a slow part behind it', async () => {
        calendars.closed.set('team', notAllowed);
        await pullAtMinute(5);
        const slow = { calendar: 'sales', release: () => {} };
        calendars.slow = slow;
        calendars.addEverywhere(minute(9));
        const pull = pullAtMinute(10);
        await jest.advanceTimersByTimeAsync(2 * MINUTE);
        await pull;
        slow.release();
        calendars.asked.length = 0;

        await pullAtMinute(15);

        expect(calendars.asked.map(({ calendar }) => calendar)).toEqual(['support']);
        expect([...taken]).toEqual([`sales ${minute(9)}`, `support ${minute(9)}`]);
        expect(unreadParts()).toMatchObject([{ part: 'team', count: 2 }]);
    });

    it('is still the first read of the days a person asked for', async () => {
        calendars.closed.set('sales', notAllowed);
        await pullAtMinute(5);
        calendars.closed.clear();

        await pullAtMinute(10);

        const second = calendars.asked.slice(3);
        expect(second).toEqual([
            { calendar: 'team', since: minute(5), backfill: false },
            { calendar: 'sales', since: minute(0), backfill: true },
            { calendar: 'support', since: minute(5), backfill: false },
        ]);
    });

    it('stays known when the same read ends only some pulls later', async () => {
        calendars.closed.set('team', notAllowed);

        await pullAtMinute(5, 1);
        await pullAtMinute(10, 1);
        await pullAtMinute(15, 1);

        expect(cursor!.cursor).toBeNull();
        expect(unreadParts()).toMatchObject([{ part: 'team', count: 1 }]);
    });

    it('is forgotten when it is taken out of the settings', async () => {
        calendars.closed.set('sales', notAllowed);
        await pullAtMinute(5);
        calendars.names = ['team', 'support'];

        await pullAtMinute(10);

        expect(unreadParts()).toEqual([]);
    });

    it('is worth a word to the person from the third time on', async () => {
        calendars.closed.set('sales', notAllowed);
        const worthAWord: boolean[] = [];
        for (const nr of [5, 10, 15]) {
            await pullAtMinute(nr);
            worthAWord.push(eventSourceUnreadPartNeedsAttention(unreadParts()[0]));
        }

        expect(worthAWord).toEqual([false, false, true]);
    });

    it.each([
        ['the key is refused', 401, 'credential_rejected'],
        ['the limit is reached', 429, 'rate_limited'],
        ['the service is down', 503, 'unreachable'],
    ])('stops the whole source when %s', async (_case, status, reason) => {
        await pullAtMinute(0);
        const before = cursor;
        calendars.closed.set('sales', Object.assign(new Error('no'), { status }));

        await pullAtMinute(5);

        expect(cursor).toBe(before);
        expect(readEventSourceFailure(metadata)).toMatchObject({ reason });
        expect(unreadParts()).toEqual([]);
        expect(calendars.asked.at(-1)!.calendar).toBe('sales');
    });

    it.each([
        ['the first part', ['team'], false],
        ['a part after one that was read', ['sales'], true],
        ['a part after one that may not be read', ['sales', 'team'], false],
    ])('tells what is still read when the key is refused at %s', async (_case, closed, isRead) => {
        const [refused, ...notReadable] = closed;
        calendars.closed.set(refused, Object.assign(new Error('no'), { status: 401 }));
        for (const calendar of notReadable) calendars.closed.set(calendar, notAllowed);

        await pullAtMinute(5);

        const failure = readEventSourceFailure(metadata)!;
        expect(failure.reason).toBe('credential_rejected');
        expect(eventSourceFailureLeavesAPart(failure)).toBe(isRead);
        expect(failure.lastReadAt !== null).toBe(isRead);
    });

    it('does not move on while the part cannot be noted', async () => {
        await pullAtMinute(0);
        const before = cursor;
        calendars.closed.set('sales', notAllowed);
        changeMetadata.mockRejectedValue(new Error('no database'));

        await pullAtMinute(5);

        expect(cursor).toBe(before);
    });

    it('keeps no text of the service', async () => {
        calendars.closed.set('sales', notAllowed);

        await pullAtMinute(5);

        expect(JSON.stringify(metadata)).not.toContain('mara@example.com');
        expect(metadata.version).toBe(1);
    });

    it('writes nothing for a source whose parts can all be read', async () => {
        await pullAtMinute(5);

        expect(changeMetadata).not.toHaveBeenCalled();
    });
});
