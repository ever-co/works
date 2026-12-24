import { Logger } from '@nestjs/common';
import { readEventSourceFailure, type IngestedEventEnvelope } from '@ever-works/contracts';
import type { EventSourcePullInput, EventSourcePullResult } from '@ever-works/plugin';
import type { UserPluginRepository } from '../../plugins/repositories/user-plugin.repository';
import type { PluginRegistryService } from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import type { EventIngestService } from '../event-ingest.service';
import { EventSourcePullService } from '../event-source-pull.service';
import type { IngestCursorRepository, SaveIngestCursorData } from '../ingest-cursor.repository';

const PLUGIN = 'chat-connector';
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

type Pull = (input: EventSourcePullInput) => Promise<EventSourcePullResult>;

const event = (sourceEventId: string) => ({ sourceEventId }) as IngestedEventEnvelope;
const after = <T>(ms: number, answer: T) =>
    new Promise<T>((resolve) => setTimeout(resolve, ms, answer));

describe('how long one event source keeps the others waiting', () => {
    let pullOf: Record<string, Pull>;
    let cursors: Map<string, SaveIngestCursorData>;
    let metadataOf: Record<string, Record<string, unknown>>;
    let taken: string[];
    let warn: jest.SpyInstance;
    let channel: string;
    let service: EventSourcePullService;

    beforeEach(() => {
        jest.useFakeTimers();
        warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
        pullOf = {};
        cursors = new Map();
        metadataOf = {};
        taken = [];
        channel = 'garden';

        const pullEvents: Pull = (input) => pullOf[String(input.settings!.token)](input);
        const ingest = async (userId: string, events: IngestedEventEnvelope[]) => {
            taken.push(...events.map(({ sourceEventId }) => `${userId}: ${sourceEventId}`));
            return { inserted: events.length, duplicates: 0, rejected: 0, filtered: 0 };
        };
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
            {
                getSettings: async (_pluginId: string, { userId }: { userId: string }) => ({
                    token: userId,
                    channel,
                }),
            } as unknown as PluginSettingsService,
            {
                findByPlugin: async () =>
                    ['mara', 'tom'].map((userId) => ({
                        userId,
                        pluginId: PLUGIN,
                        enabled: true,
                        metadata: metadataOf[userId],
                    })),
                changeMetadata: async (
                    userId: string,
                    _pluginId: string,
                    change: (metadata: object) => Record<string, unknown>,
                ) => {
                    metadataOf[userId] = change(metadataOf[userId] ?? {});
                },
            } as unknown as UserPluginRepository,
        );
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    it('reads the next person two minutes after a service stopped answering', async () => {
        pullOf.mara = () => new Promise(() => {});
        pullOf.tom = async () => ({ events: [event('hello')] });

        const pull = service.pullSources();
        await jest.advanceTimersByTimeAsync(2 * MINUTE);

        expect(taken).toEqual(['tom: hello']);
        await expect(pull).resolves.toMatchObject({ pulled: 1, errors: 1 });
        expect(cursors.has('mara')).toBe(false);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Took longer than 120 seconds'));
    });

    it('tells the person that the service cannot be reached, not to check the settings', async () => {
        pullOf.mara = () => new Promise(() => {});
        pullOf.tom = async () => ({ events: [] });

        const pull = service.pullSources();
        await jest.advanceTimersByTimeAsync(5 * MINUTE);
        await pull;

        expect(readEventSourceFailure(metadataOf.mara)).toMatchObject({
            reason: 'unreachable',
            count: 1,
        });
        expect(readEventSourceFailure(metadataOf.tom)).toBeNull();
    });

    it('gets a page through that needs longer than the limit, and asks for it only once', async () => {
        const mara = jest.fn(() => after(130 * SECOND, { events: [event('late')] }));
        pullOf.mara = mara;
        pullOf.tom = async () => ({ events: [] });
        const askedAt = new Date();

        const first = service.pullSources();
        await jest.advanceTimersByTimeAsync(5 * MINUTE);
        await expect(first).resolves.toMatchObject({ errors: 1 });
        const takenByTheFirst = [...taken];
        await service.pullSources();

        expect(takenByTheFirst).toEqual([]);
        expect(taken).toEqual(['mara: late']);
        expect(mara).toHaveBeenCalledTimes(1);
        // What happened after the page was asked for is not in it: the next sweep has to read it.
        expect(cursors.get('mara')).toMatchObject({ cursor: null, watermark: askedAt });
    });

    it('asks again after ten minutes without an answer', async () => {
        const mara = jest.fn(() => new Promise<never>(() => {}));
        pullOf.mara = mara;
        pullOf.tom = async () => ({ events: [] });

        for (let tick = 0; tick < 3; tick += 1) {
            const pull = service.pullSources();
            await jest.advanceTimersByTimeAsync(5 * MINUTE);
            await pull;
        }

        expect(mara).toHaveBeenCalledTimes(2);
    });

    it('asks again at once when the person changed the settings', async () => {
        const mara = jest.fn(() => new Promise<never>(() => {}));
        pullOf.mara = mara;
        pullOf.tom = async () => ({ events: [] });
        const first = service.pullSources();
        await jest.advanceTimersByTimeAsync(5 * MINUTE);
        await first;
        channel = 'another one';

        const second = service.pullSources();
        await jest.advanceTimersByTimeAsync(5 * MINUTE);
        await second;

        expect(mara).toHaveBeenCalledTimes(2);
    });

    it('keeps the pages it read when a later one is cut off', async () => {
        const seconds = [50, 75, 10];
        const asked: number[] = [];
        pullOf.mara = ({ cursor }) => {
            const page = Number(cursor ?? 0);
            asked.push(page);
            const isLast = page === seconds.length - 1;
            const nextCursor = isLast ? undefined : `${page + 1}`;
            return after(seconds[page] * SECOND, { events: [event(`${page}`)], nextCursor });
        };
        pullOf.tom = async () => ({ events: [] });

        const first = service.pullSources();
        await jest.advanceTimersByTimeAsync(5 * MINUTE);
        await expect(first).resolves.toMatchObject({ pulled: 2, errors: 0 });
        const second = service.pullSources();
        await jest.advanceTimersByTimeAsync(5 * MINUTE);
        await second;

        expect(asked).toEqual([0, 1, 2]);
        expect(taken).toEqual(['mara: 0', 'mara: 1', 'mara: 2']);
        expect(cursors.get('mara')!.cursor).toBeNull();
    });

    it('asks for the first page again after a refusal in the middle', async () => {
        pullOf.mara = async ({ cursor }) => {
            if (cursor) throw new Error('not in this channel');
            return { events: [event('first channel')], nextCursor: 'second channel' };
        };
        pullOf.tom = async () => ({ events: [] });

        await service.pullSources();

        expect(cursors.has('mara')).toBe(false);
    });

    it('does not trip over an error that comes after the limit', async () => {
        pullOf.mara = () =>
            after(3 * MINUTE, null).then(() => {
                throw new Error('gave up at last');
            });
        pullOf.tom = async () => ({ events: [] });

        const pull = service.pullSources();
        await jest.advanceTimersByTimeAsync(5 * MINUTE);

        await expect(pull).resolves.toMatchObject({ pulled: 1, errors: 1 });
    });

    it('lets a slow source go on where it stopped, instead of failing it', async () => {
        const asked: Array<string | undefined> = [];
        pullOf.mara = ({ cursor }) => {
            asked.push(cursor);
            const page = Number(cursor ?? 0);
            return after(40 * SECOND, { events: [event(`${page}`)], nextCursor: `${page + 1}` });
        };
        pullOf.tom = async () => ({ events: [event('hello')] });

        const first = service.pullSources();
        await jest.advanceTimersByTimeAsync(80 * SECOND);

        await expect(first).resolves.toMatchObject({ pulled: 2, errors: 0 });
        expect(taken).toEqual(['mara: 0', 'mara: 1', 'tom: hello']);

        const second = service.pullSources();
        await jest.advanceTimersByTimeAsync(80 * SECOND);
        await second;

        expect(asked).toEqual([undefined, '1', '2', '3']);
    });

    it('waits for one answer that takes more than a minute', async () => {
        pullOf.mara = () => after(110 * SECOND, { events: [event('slow')] });
        pullOf.tom = async () => ({ events: [] });

        const pull = service.pullSources();
        await jest.advanceTimersByTimeAsync(110 * SECOND);

        await expect(pull).resolves.toMatchObject({ pulled: 2, errors: 0 });
        expect(taken).toEqual(['mara: slow']);
    });

    it('leaves no timer behind', async () => {
        pullOf.mara = async () => ({ events: [] });
        pullOf.tom = async () => ({ events: [] });

        await service.pullSources();

        expect(jest.getTimerCount()).toBe(0);
    });
});
