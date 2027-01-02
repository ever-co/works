import { Logger } from '@nestjs/common';
import {
    eventSourceFailureNeedsAttention,
    readEventSourceFailure,
    type IngestedEventEnvelope,
} from '@ever-works/contracts';
import type { EventSourcePullInput, EventSourcePullResult } from '@ever-works/plugin';
import { DataSource } from 'typeorm';
import type { ActivityLogService } from '../../activity-log/activity-log.service';
import { IngestCursor } from '../../entities/ingest-cursor.entity';
import { IngestedEvent } from '../../entities/ingested-event.entity';
import { PluginEntity } from '../../plugins/entities/plugin.entity';
import { UserPluginEntity } from '../../plugins/entities/user-plugin.entity';
import { UserPluginRepository } from '../../plugins/repositories/user-plugin.repository';
import type { PluginRegistryService } from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import { EventIngestService } from '../event-ingest.service';
import { EventSourcePullService } from '../event-source-pull.service';
import { IngestCursorRepository } from '../ingest-cursor.repository';
import { IngestedEventRepository } from '../ingested-event.repository';

const USER = 'mara';
const PLUGIN = 'chat-connector';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.now();
const YESTERDAY = new Date(NOW - DAY);
const EPOCH = new Date(0).toISOString();
const REFUSALS = 3;

/** One event an hour, two on a page. A position the service gave out can expire. */
class ChatService {
    readonly askedSince: string[] = [];
    failWith: Error | null = null;
    expiredBefore = 0;
    refusedOffset = -1;
    private readonly events: { id: string; at: number }[] = [];
    private positions = 0;

    constructor(private readonly startsNow: boolean) {}

    addHourly(from: number, to: number): void {
        for (let at = from + HOUR / 2; at < to; at += HOUR) {
            this.events.push({ id: `event-${at}`, at });
        }
    }

    expirePositions(): void {
        this.expiredBefore = this.positions + 1;
    }

    idsSince(from: number): string[] {
        return this.events.filter(({ at }) => at >= from).map(({ id }) => id);
    }

    readonly pullEvents = async ({
        since,
        cursor,
        settings,
    }: EventSourcePullInput): Promise<EventSourcePullResult> => {
        if (this.failWith) throw this.failWith;
        let from = Date.parse(since);
        let offset = 0;
        if (cursor) {
            const position = JSON.parse(cursor) as { from: number; offset: number; nr: number };
            const isExpired = position.nr < this.expiredBefore;
            if (isExpired || position.offset === this.refusedOffset) {
                throw Object.assign(new Error('The position has expired'), { status: 400 });
            }
            ({ from, offset } = position);
        } else {
            this.askedSince.push(since);
            if (from === 0 && this.startsNow) {
                from = Date.now() - Number(settings.backfillDays ?? 0) * DAY;
            }
        }
        const found = this.events.filter(({ at }) => at >= from);
        const page = found.slice(offset, offset + 2);
        const events = page.map(({ id, at }) => envelope(id, at));
        if (offset + 2 >= found.length) return { events };
        this.positions += 1;
        const next = { from, offset: offset + 2, nr: this.positions };
        return { events, nextCursor: JSON.stringify(next) };
    };
}

function envelope(id: string, at: number): IngestedEventEnvelope {
    return {
        source: 'chat',
        sourceEventId: id,
        kind: 'chat.message',
        occurredAt: new Date(at).toISOString(),
        payload: {},
    } as IngestedEventEnvelope;
}

describe('a position the service no longer accepts (better-sqlite3)', () => {
    let dataSource: DataSource;
    let service: ChatService;
    let settings: Record<string, unknown>;

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [PluginEntity, UserPluginEntity, IngestCursor, IngestedEvent],
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        await dataSource.getRepository(UserPluginEntity).save({
            userId: USER,
            pluginId: PLUGIN,
            pluginEntityId: 'entity-1',
            enabled: true,
            settings: {},
            secretSettings: {},
            metadata: {},
        });
        for (const level of ['log', 'warn', 'debug'] as const) {
            jest.spyOn(Logger.prototype, level).mockImplementation(() => {});
        }
        settings = {};
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await dataSource.destroy();
    });

    function connect(startsNow: boolean): EventSourcePullService {
        service = new ChatService(startsNow);
        const plugin = { id: PLUGIN, pullEvents: service.pullEvents };
        return new EventSourcePullService(
            new EventIngestService(
                new IngestedEventRepository(dataSource.getRepository(IngestedEvent)),
                {} as ActivityLogService,
            ),
            new IngestCursorRepository(dataSource.getRepository(IngestCursor)),
            {
                getByCapability: () => [{ plugin, state: 'loaded' }],
                isPluginEnabledForScope: async () => true,
            } as unknown as PluginRegistryService,
            { getSettings: async () => settings } as unknown as PluginSettingsService,
            new UserPluginRepository(dataSource.getRepository(UserPluginEntity)),
        );
    }

    const taken = async () => {
        const rows = await dataSource.getRepository(IngestedEvent).find();
        return rows.map(({ sourceEventId }) => sourceEventId).sort();
    };
    const cursorRow = () =>
        dataSource.getRepository(IngestCursor).findOneByOrFail({ userId: USER });
    const failure = async () => {
        const rows = dataSource.getRepository(UserPluginEntity);
        return readEventSourceFailure((await rows.findOneByOrFail({ userId: USER })).metadata);
    };
    const lastCompleteReadYesterday = () =>
        dataSource.getRepository(IngestCursor).save({
            userId: USER,
            pluginId: PLUGIN,
            cursor: null,
            watermark: YESTERDAY,
            sweepStartedAt: null,
        });
    const pullTimes = async (pull: EventSourcePullService, times: number) => {
        for (let nr = 0; nr < times; nr += 1) {
            await pull.pullSources();
        }
    };

    it('reads again from the last complete read, as after a pause, and takes nothing twice', async () => {
        const pull = connect(true);
        await lastCompleteReadYesterday();
        service.addHourly(NOW - 5 * DAY, NOW);
        await pull.pullSources();
        const before = await taken();
        service.expirePositions();

        await pullTimes(pull, REFUSALS + 3);

        const yesterday = YESTERDAY.toISOString();
        expect(before).toHaveLength(10);
        expect(service.askedSince).toEqual([yesterday, yesterday]);
        expect(await taken()).toEqual(service.idsSince(YESTERDAY.getTime()).sort());
        expect(await failure()).toBeNull();
    });

    it('does not read the whole history of a service that starts where it is told', async () => {
        const pull = connect(false);
        service.addHourly(NOW - 30 * DAY, NOW);
        await pull.pullSources();
        const before = await taken();
        const { sweepStartedAt } = await cursorRow();
        service.expirePositions();
        service.addHourly(NOW + HOUR, NOW + DAY);

        await pullTimes(pull, REFUSALS + 3);

        expect(service.askedSince).toEqual([EPOCH, sweepStartedAt!.toISOString()]);
        expect(await taken()).toEqual([...before, ...service.idsSince(NOW)].sort());
    });

    it('loses nothing of a first read that started "now"', async () => {
        const pull = connect(true);
        service.addHourly(NOW + HOUR, NOW + DAY);
        await pull.pullSources();
        service.expirePositions();

        await pullTimes(pull, REFUSALS + 3);

        expect(await taken()).toEqual(service.idsSince(NOW).sort());
    });

    it('starts the days before the first read again when the person asked for them', async () => {
        settings = { backfillDays: 2 };
        const pull = connect(true);
        service.addHourly(NOW - 2 * DAY, NOW);
        await pull.pullSources();
        service.expirePositions();

        await pullTimes(pull, REFUSALS + 5);

        expect(service.askedSince).toEqual([EPOCH, EPOCH]);
        expect(await taken()).toEqual(service.idsSince(NOW - 2 * DAY).sort());
    });

    it.each([
        ['the key is refused', { status: 401 }],
        ['a permission is missing', { status: 403 }],
        ['the limit is reached', { status: 429 }],
        ['the service is down', { status: 503 }],
    ])('keeps the position while %s, also after two odd answers', async (_case, answer) => {
        const pull = connect(true);
        await lastCompleteReadYesterday();
        service.addHourly(NOW - DAY, NOW);
        await pull.pullSources();
        const { cursor } = await cursorRow();
        service.failWith = Object.assign(new Error('odd'), { status: 400 });
        await pullTimes(pull, REFUSALS - 1);
        service.failWith = Object.assign(new Error('no'), answer);

        await pullTimes(pull, REFUSALS);

        expect(cursor).not.toBeNull();
        expect((await cursorRow()).cursor).toBe(cursor);
    });

    it('keeps the position when only a later page of the same pull is refused', async () => {
        const pull = connect(true);
        await lastCompleteReadYesterday();
        service.addHourly(NOW - DAY, NOW);
        await pull.pullSources();
        const { cursor } = await cursorRow();
        service.refusedOffset = 14;

        await pullTimes(pull, REFUSALS + 1);

        expect(service.askedSince).toHaveLength(1);
        expect((await cursorRow()).cursor).toBe(cursor);
    });

    it('still asks for attention when every later read is stopped again', async () => {
        const pull = connect(true);
        await lastCompleteReadYesterday();
        service.addHourly(NOW - DAY, NOW);
        await pull.pullSources();
        const { sweepStartedAt: lastReadAt } = await cursorRow();
        service.expirePositions();
        await pullTimes(pull, REFUSALS + 1);
        service.expirePositions();
        await pullTimes(pull, 2);

        const stored = await failure();
        expect(eventSourceFailureNeedsAttention(stored)).toBe(true);
        expect(stored).toMatchObject({ count: 4, lastReadAt: lastReadAt!.toISOString() });
    });
});
