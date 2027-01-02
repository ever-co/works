import { Logger } from '@nestjs/common';
import {
    eventSourceFailureLeavesAPart,
    eventSourceFailureNeedsAttention,
    readEventSourceFailure,
} from '@ever-works/contracts';
import { EventSourceNotConfiguredError } from '@ever-works/plugin';
import type { UserPluginEntity } from '../../plugins/entities/user-plugin.entity';
import type { UserPluginRepository } from '../../plugins/repositories/user-plugin.repository';
import type { PluginRegistryService } from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import type { EventIngestService } from '../event-ingest.service';
import { EventSourcePullService } from '../event-source-pull.service';
import type { IngestCursorRepository, SaveIngestCursorData } from '../ingest-cursor.repository';

const PLUGIN = 'tracker-connector';
const refused = Object.assign(new Error('Bearer secret-1 is not valid'), { status: 401 });
const down = Object.assign(new Error('Bad gateway'), { status: 502 });

/** The rows of the people who switched the source on, with the one change the pull makes to them. */
class People {
    readonly rows = new Map<string, UserPluginEntity>();

    readonly findByPlugin = jest.fn(async () => [...this.rows.values()]);

    readonly changeMetadata = jest.fn(
        async (
            userId: string,
            _pluginId: string,
            change: (metadata: UserPluginEntity['metadata']) => UserPluginEntity['metadata'],
        ) => {
            const row = this.rows.get(userId)!;
            this.rows.set(userId, { ...row, metadata: change(row.metadata) });
        },
    );

    add(userId: string): void {
        const row = { userId, pluginId: PLUGIN, enabled: true, metadata: { version: 1 } };
        this.rows.set(userId, row as unknown as UserPluginEntity);
    }
}

describe('what stays of a failed pull', () => {
    let people: People;
    let service: EventSourcePullService;
    let pullEvents: jest.Mock;
    let ingest: jest.Mock;
    let warn: jest.SpyInstance;

    beforeEach(async () => {
        jest.useFakeTimers({ now: new Date('2026-12-17T08:00:00.000Z') });
        warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
        jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});

        people = new People();
        people.add('mara');
        const cursors = new Map<string, SaveIngestCursorData>();

        pullEvents = jest.fn().mockResolvedValue({ events: [] });
        ingest = jest.fn();
        service = new EventSourcePullService(
            { ingest } as unknown as EventIngestService,
            {
                findByUserAndPlugin: async (userId: string) => cursors.get(userId) ?? null,
                save: async (row: SaveIngestCursorData) => cursors.set(row.userId, row),
            } as unknown as IngestCursorRepository,
            {
                getByCapability: () => [{ plugin: { id: PLUGIN, pullEvents }, state: 'loaded' }],
                isPluginEnabledForScope: async () => true,
            } as unknown as PluginRegistryService,
            { getSettings: async () => ({}) } as unknown as PluginSettingsService,
            people as unknown as UserPluginRepository,
        );
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    const failureOf = (userId = 'mara') =>
        readEventSourceFailure(people.rows.get(userId)!.metadata);

    const pullAt = async (time: string) => {
        jest.setSystemTime(new Date(time));
        return service.pullSources();
    };

    it('keeps why and since when, counts on, and never switches the source off', async () => {
        await pullAt('2026-12-17T08:00:00.000Z');
        pullEvents.mockRejectedValue(down);
        await pullAt('2026-12-17T08:05:00.000Z');
        await pullAt('2026-12-17T08:10:00.000Z');
        expect(eventSourceFailureNeedsAttention(failureOf())).toBe(false);

        await pullAt('2026-12-17T08:15:00.000Z');

        const failure = failureOf();
        expect(failure).toEqual({
            reason: 'unreachable',
            count: 3,
            firstFailedAt: '2026-12-17T08:05:00.000Z',
            lastFailedAt: '2026-12-17T08:15:00.000Z',
            lastReadAt: '2026-12-17T08:00:00.000Z',
        });
        expect(eventSourceFailureNeedsAttention(failure)).toBe(true);
        expect(people.rows.get('mara')).toMatchObject({ enabled: true, metadata: { version: 1 } });
    });

    it('asks for attention at the first refused key of a source that never worked', async () => {
        pullEvents.mockRejectedValue(refused);

        await pullAt('2026-12-17T08:00:00.000Z');

        const failure = failureOf();
        expect(failure).toMatchObject({
            reason: 'credential_rejected',
            count: 1,
            lastReadAt: null,
        });
        expect(eventSourceFailureNeedsAttention(failure)).toBe(true);
    });

    it('keeps the text of the service out of what is stored', async () => {
        pullEvents.mockRejectedValue(refused);

        await service.pullSources();

        expect(JSON.stringify(people.rows.get('mara'))).not.toContain('secret-1');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not valid'));
    });

    it('is gone after the first pull that works', async () => {
        pullEvents.mockRejectedValueOnce(refused);
        await service.pullSources();

        await service.pullSources();

        expect(people.rows.get('mara')!.metadata).toEqual({ version: 1 });
    });

    it('is gone when the person takes the key out', async () => {
        pullEvents.mockRejectedValueOnce(refused);
        await service.pullSources();
        pullEvents.mockRejectedValue(new EventSourceNotConfiguredError('no key'));

        await service.pullSources();

        expect(people.rows.get('mara')!.metadata).toEqual({ version: 1 });
    });

    it('names the start of a long read as the last one that worked', async () => {
        pullEvents.mockResolvedValue({ events: [], nextCursor: 'more' });
        await pullAt('2026-12-17T08:00:00.000Z');
        pullEvents.mockRejectedValue(refused);

        await pullAt('2026-12-17T08:05:00.000Z');

        expect(failureOf()?.lastReadAt).toBe('2026-12-17T08:00:00.000Z');
    });

    it('does not say "never" when only the later pages of the first read fail', async () => {
        const firstPage = { events: [], nextCursor: 'page-2' };
        pullEvents.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(refused);
        await pullAt('2026-12-17T08:00:00.000Z');
        pullEvents.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(refused);

        await pullAt('2026-12-18T08:00:00.000Z');

        expect(failureOf()?.lastReadAt).toBe('2026-12-17T08:00:00.000Z');
    });

    it('keeps when a failed pull still read one of two channels, and when it last did', async () => {
        await pullAt('2026-12-17T08:00:00.000Z');
        const firstChannel = { events: [], nextCursor: 'channel-2' };
        pullEvents.mockResolvedValueOnce(firstChannel).mockRejectedValueOnce(down);
        await pullAt('2026-12-18T08:00:00.000Z');
        const inPart = failureOf()!;
        pullEvents.mockRejectedValueOnce(refused);

        await pullAt('2026-12-19T08:00:00.000Z');

        expect(eventSourceFailureLeavesAPart(inPart)).toBe(true);
        expect(eventSourceFailureLeavesAPart(failureOf()!)).toBe(false);
        expect(failureOf()).toMatchObject({
            lastReadAt: '2026-12-17T08:00:00.000Z',
            lastPartReadAt: '2026-12-18T08:00:00.000Z',
        });
    });

    it('does not blame the key for a failure of our own', async () => {
        pullEvents.mockResolvedValue({ events: [{}] });
        ingest.mockRejectedValue(refused);

        await service.pullSources();

        expect(failureOf()?.reason).toBe('failed');
    });

    it('writes what a client says that throws no error into the log', async () => {
        pullEvents.mockRejectedValue({ success: false, error: 'over the limit', errorCode: 429 });

        await service.pullSources();

        expect(failureOf()?.reason).toBe('rate_limited');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('over the limit'));
    });

    it('goes on with the next person when a failure cannot be stored', async () => {
        people.add('noor');
        pullEvents.mockRejectedValue(refused);
        people.changeMetadata.mockRejectedValueOnce(new Error('database is locked'));

        const result = await service.pullSources();

        expect(result.errors).toBe(2);
        expect(failureOf('mara')).toBeNull();
        expect(failureOf('noor')).toMatchObject({ reason: 'credential_rejected', count: 1 });
    });
});
