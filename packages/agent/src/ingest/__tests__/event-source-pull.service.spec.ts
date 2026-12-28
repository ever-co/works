import { EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY } from '@ever-works/contracts';
import { EventSourcePullService } from '../event-source-pull.service';
import type { EventIngestService } from '../event-ingest.service';
import type { IngestCursorRepository } from '../ingest-cursor.repository';
import type { PluginRegistryService } from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import type { UserPluginRepository } from '../../plugins/repositories/user-plugin.repository';

/**
 * Event-ingest pull path (Wave 8) — unit contract for
 * `EventSourcePullService.pullSources()`: per-(plugin, user) cursor
 * isolation, watermark/sweep protocol and the one-broken-source-never-
 * kills-the-batch guarantee.
 */

const EPOCH_ISO = new Date(0).toISOString();

interface FakePlugin {
    id: string;
    capabilities: string[];
    pullEvents?: jest.Mock;
}

function makeEnvelope(source: string, sourceEventId: string) {
    return {
        id: `env-${sourceEventId}`,
        source,
        sourceEventId,
        kind: `${source}.thing`,
        occurredAt: '2026-07-24T10:00:00.000Z',
        payload: {},
    };
}

describe('EventSourcePullService', () => {
    let ingestMock: jest.Mock;
    let eventIngestService: EventIngestService;
    let cursorRows: Map<
        string,
        { cursor?: string | null; watermark?: Date | null; sweepStartedAt?: Date | null }
    >;
    let cursorSaveMock: jest.Mock;
    let cursorRepository: IngestCursorRepository;
    let registered: Array<{ plugin: FakePlugin; state: string }>;
    let registry: PluginRegistryService;
    let settingsService: PluginSettingsService;
    let userRows: Record<string, Array<{ userId: string; enabled: boolean }>>;
    let userPluginRepository: UserPluginRepository;
    let userPluginMetadata: Record<string, unknown>;

    const cursorKey = (userId: string, pluginId: string) => `${userId}\0${pluginId}`;

    function makeService(): EventSourcePullService {
        return new EventSourcePullService(
            eventIngestService,
            cursorRepository,
            registry,
            settingsService,
            userPluginRepository,
        );
    }

    beforeEach(() => {
        ingestMock = jest
            .fn()
            .mockResolvedValue({ inserted: 1, duplicates: 0, rejected: 0, filtered: 0 });
        eventIngestService = { ingest: ingestMock } as unknown as EventIngestService;

        cursorRows = new Map();
        cursorSaveMock = jest.fn().mockImplementation(async (data) => {
            cursorRows.set(cursorKey(data.userId, data.pluginId), data);
            return data;
        });
        cursorRepository = {
            findByUserAndPlugin: jest
                .fn()
                .mockImplementation(async (userId: string, pluginId: string) => {
                    const row = cursorRows.get(cursorKey(userId, pluginId));
                    return row ? { userId, pluginId, ...row } : null;
                }),
            save: cursorSaveMock,
        } as unknown as IngestCursorRepository;

        registered = [];
        registry = {
            getByCapability: jest.fn().mockImplementation(() => registered),
            isPluginEnabledForScope: jest.fn().mockResolvedValue(true),
        } as unknown as PluginRegistryService;

        settingsService = {
            getSettings: jest.fn().mockResolvedValue({ apiKey: 'secret-key' }),
        } as unknown as PluginSettingsService;

        userRows = {};
        userPluginMetadata = {};
        userPluginRepository = {
            findByUserAndPlugin: jest.fn(async () => ({ metadata: userPluginMetadata })),
            findByPlugin: jest
                .fn()
                .mockImplementation(async (pluginId: string) => userRows[pluginId] ?? []),
        } as unknown as UserPluginRepository;
    });

    function addSource(id: string, state = 'loaded'): FakePlugin {
        const plugin: FakePlugin = {
            id,
            capabilities: ['connector', 'event-source'],
            pullEvents: jest.fn().mockResolvedValue({ events: [] }),
        };
        registered.push({ plugin, state });
        return plugin;
    }

    it('degrades to a no-op when the plugin system is not wired in this runtime', async () => {
        const service = new EventSourcePullService(eventIngestService, cursorRepository);
        const result = await service.pullSources();
        expect(result).toEqual({
            sources: 0,
            pulled: 0,
            pages: 0,
            inserted: 0,
            duplicates: 0,
            rejected: 0,
            filtered: 0,
            errors: 0,
        });
    });

    it('pulls with an epoch since on first pull, resolved settings (secrets included), and ingests the envelopes', async () => {
        const plugin = addSource('linear-connector');
        plugin.pullEvents!.mockResolvedValueOnce({
            events: [makeEnvelope('linear-connector', 'e1')],
        });
        userRows['linear-connector'] = [{ userId: 'user-1', enabled: true }];

        const result = await makeService().pullSources();

        expect(settingsService.getSettings).toHaveBeenCalledWith('linear-connector', {
            userId: 'user-1',
            includeSecrets: true,
        });
        expect(plugin.pullEvents).toHaveBeenCalledWith({
            since: EPOCH_ISO,
            settings: { apiKey: 'secret-key' },
        });
        expect(ingestMock).toHaveBeenCalledWith('user-1', [makeEnvelope('linear-connector', 'e1')]);
        expect(result).toMatchObject({ sources: 1, pulled: 1, pages: 1, inserted: 1, errors: 0 });
    });

    it('completed sweeps advance the watermark to the sweep start and clear the cursor', async () => {
        addSource('linear-connector');
        userRows['linear-connector'] = [{ userId: 'user-1', enabled: true }];
        const before = Date.now();

        await makeService().pullSources();

        expect(cursorSaveMock).toHaveBeenCalledTimes(1);
        const saved = cursorSaveMock.mock.calls[0][0];
        expect(saved).toMatchObject({
            userId: 'user-1',
            pluginId: 'linear-connector',
            cursor: null,
        });
        expect(saved.sweepStartedAt).toBeNull();
        expect(saved.watermark).toBeInstanceOf(Date);
        expect(saved.watermark.getTime()).toBeGreaterThanOrEqual(before);
    });

    it('keeps per-(plugin, user) cursors isolated — each pair pulls with its OWN watermark and cursor', async () => {
        const linear = addSource('linear-connector');
        const notion = addSource('notion-connector');
        userRows['linear-connector'] = [{ userId: 'user-1', enabled: true }];
        userRows['notion-connector'] = [{ userId: 'user-1', enabled: true }];
        cursorRows.set(cursorKey('user-1', 'linear-connector'), {
            cursor: 'linear-resume',
            watermark: new Date('2026-07-20T00:00:00.000Z'),
            sweepStartedAt: new Date('2026-07-24T00:00:00.000Z'),
        });
        cursorRows.set(cursorKey('user-1', 'notion-connector'), {
            cursor: null,
            watermark: new Date('2026-07-22T00:00:00.000Z'),
            sweepStartedAt: null,
        });

        await makeService().pullSources();

        expect(linear.pullEvents).toHaveBeenCalledWith({
            since: '2026-07-20T00:00:00.000Z',
            cursor: 'linear-resume',
            settings: { apiKey: 'secret-key' },
        });
        expect(notion.pullEvents).toHaveBeenCalledWith({
            since: '2026-07-22T00:00:00.000Z',
            settings: { apiKey: 'secret-key' },
        });
        // Completion writes stay per-pair too.
        const savedFor = (pluginId: string) =>
            cursorSaveMock.mock.calls.find((c) => c[0].pluginId === pluginId)?.[0];
        // The resumed linear sweep completes at its ORIGINAL start, not now.
        expect(savedFor('linear-connector').watermark.toISOString()).toBe(
            '2026-07-24T00:00:00.000Z',
        );
        expect(savedFor('notion-connector').watermark.toISOString()).not.toBe(
            '2026-07-24T00:00:00.000Z',
        );
    });

    it('an error in one plugin does not kill the batch — the other sources still pull', async () => {
        const broken = addSource('broken-connector');
        broken.pullEvents!.mockRejectedValue(new Error('boom'));
        const healthy = addSource('notion-connector');
        userRows['broken-connector'] = [{ userId: 'user-1', enabled: true }];
        userRows['notion-connector'] = [{ userId: 'user-1', enabled: true }];

        const result = await makeService().pullSources();

        expect(healthy.pullEvents).toHaveBeenCalledTimes(1);
        expect(result.errors).toBe(1);
        expect(result.pulled).toBe(1);
        expect(result.sources).toBe(2);
    });

    it("one user's failure (e.g. not configured) does not stop the plugin's other users", async () => {
        const plugin = addSource('linear-connector');
        const notConfigured = new Error('no key');
        notConfigured.name = 'EventSourceNotConfiguredError';
        plugin
            .pullEvents!.mockRejectedValueOnce(notConfigured)
            .mockResolvedValueOnce({ events: [makeEnvelope('linear-connector', 'e2')] });
        userRows['linear-connector'] = [
            { userId: 'user-1', enabled: true },
            { userId: 'user-2', enabled: true },
        ];

        const result = await makeService().pullSources();

        expect(plugin.pullEvents).toHaveBeenCalledTimes(2);
        expect(ingestMock).toHaveBeenCalledWith('user-2', expect.any(Array));
        expect(result.errors).toBe(1);
        expect(result.pulled).toBe(1);
    });

    it('skips disabled user rows, scope-disabled users and unloaded plugins', async () => {
        const plugin = addSource('linear-connector');
        const cold = addSource('cold-connector', 'registered');
        userRows['linear-connector'] = [
            { userId: 'user-off', enabled: false },
            { userId: 'user-scope-off', enabled: true },
        ];
        (registry.isPluginEnabledForScope as jest.Mock).mockResolvedValue(false);

        const result = await makeService().pullSources();

        expect(plugin.pullEvents).not.toHaveBeenCalled();
        expect(cold.pullEvents).not.toHaveBeenCalled();
        expect(result.sources).toBe(1); // the unloaded plugin is not even visited
        expect(result.pulled).toBe(0);
    });

    it('honors the per-tick page budget and persists the continuation cursor with the OLD watermark', async () => {
        const plugin = addSource('linear-connector');
        plugin.pullEvents!.mockResolvedValue({ events: [], nextCursor: 'more' });
        userRows['linear-connector'] = [{ userId: 'user-1', enabled: true }];
        cursorRows.set(cursorKey('user-1', 'linear-connector'), {
            cursor: null,
            watermark: new Date('2026-07-20T00:00:00.000Z'),
            sweepStartedAt: null,
        });

        const result = await makeService().pullSources(3);

        expect(plugin.pullEvents).toHaveBeenCalledTimes(3);
        expect(result.pages).toBe(3);
        const saved = cursorSaveMock.mock.calls[0][0];
        expect(saved.cursor).toBe('more');
        expect(saved.watermark.toISOString()).toBe('2026-07-20T00:00:00.000Z');
        expect(saved.sweepStartedAt).toBeInstanceOf(Date);
    });

    it('materializes lazy plugin proxies before pulling and tolerates a source without pullEvents', async () => {
        const real = {
            id: 'lazy-connector',
            capabilities: ['event-source'],
            pullEvents: jest.fn().mockResolvedValue({ events: [] }),
        };
        const lazy = {
            id: 'lazy-connector',
            capabilities: ['event-source'],
            __materialize: jest.fn().mockResolvedValue(real),
        };
        registered.push({ plugin: lazy as unknown as FakePlugin, state: 'loaded' });
        const empty = addSource('no-pull-connector');
        delete empty.pullEvents;
        userRows['lazy-connector'] = [{ userId: 'user-1', enabled: true }];
        userRows['no-pull-connector'] = [{ userId: 'user-1', enabled: true }];

        const result = await makeService().pullSources();

        expect(lazy.__materialize).toHaveBeenCalledTimes(1);
        expect(real.pullEvents).toHaveBeenCalledTimes(1);
        expect(result.pulled).toBe(1);
        expect(result.errors).toBe(0);
    });

    /**
     * `backfill()` capability method (audit item (l)) — the out-of-band
     * historical sibling of `pullSources()`.
     */
    describe('backfillSource', () => {
        const WINDOW = { since: '2026-06-01T00:00:00.000Z', until: '2026-07-01T00:00:00.000Z' };

        function addBackfillSource(id: string): FakePlugin & { backfill: jest.Mock } {
            const plugin = addSource(id) as FakePlugin & { backfill: jest.Mock };
            plugin.backfill = jest.fn().mockResolvedValue({ events: [], complete: true });
            return plugin;
        }

        it('reports `supported: false` for a connector that does not implement the optional method', async () => {
            addSource('linear-connector'); // pullEvents only

            const result = await makeService().backfillSource('user-1', 'linear-connector', WINDOW);

            expect(result.supported).toBe(false);
            expect(result.pages).toBe(0);
            expect(ingestMock).not.toHaveBeenCalled();
        });

        it('passes the window + resolved settings through and ingests the returned envelopes', async () => {
            const plugin = addBackfillSource('zoom-connector');
            plugin.backfill.mockResolvedValue({
                events: [makeEnvelope('zoom-connector', 'old-1')],
                complete: true,
            });

            const result = await makeService().backfillSource('user-1', 'zoom-connector', WINDOW);

            expect(plugin.backfill).toHaveBeenCalledWith({
                since: WINDOW.since,
                until: WINDOW.until,
                settings: { apiKey: 'secret-key' },
            });
            expect(ingestMock).toHaveBeenCalledWith(
                'user-1',
                [makeEnvelope('zoom-connector', 'old-1')],
                { historyBefore: expect.any(Date) },
            );
            expect(result).toMatchObject({
                supported: true,
                pages: 1,
                inserted: 1,
                complete: true,
            });
            expect(result.nextCursor).toBeUndefined();
        });

        it('pages through the window and stops at the budget, returning a resume cursor', async () => {
            const plugin = addBackfillSource('zoom-connector');
            plugin.backfill.mockResolvedValue({ events: [], nextCursor: 'more' });

            const result = await makeService().backfillSource('user-1', 'zoom-connector', {
                ...WINDOW,
                pageBudget: 3,
            });

            expect(plugin.backfill).toHaveBeenCalledTimes(3);
            expect(result.pages).toBe(3);
            expect(result.complete).toBe(false);
            expect(result.nextCursor).toBe('more');
            // The resume cursor is fed back on every subsequent page.
            expect(plugin.backfill.mock.calls[1][0]).toMatchObject({ cursor: 'more' });
        });

        it('⭐ never touches the incremental watermark — the cron sweep is left alone', async () => {
            const plugin = addBackfillSource('zoom-connector');
            plugin.backfill.mockResolvedValue({
                events: [makeEnvelope('zoom-connector', 'old-1')],
                complete: true,
            });

            await makeService().backfillSource('user-1', 'zoom-connector', WINDOW);

            // Advancing the watermark from a HISTORICAL sweep would skip
            // everything between the backfill window and now.
            expect(cursorSaveMock).not.toHaveBeenCalled();
        });

        it('counts as history only what lies before the reading position', async () => {
            const plugin = addBackfillSource('zoom-connector');
            const events = [makeEnvelope('zoom-connector', 'old-1')];
            plugin.backfill.mockResolvedValue({ events, complete: true });
            const watermark = new Date('2026-07-20T00:00:00.000Z');
            cursorRows.set(cursorKey('user-1', 'zoom-connector'), { watermark });

            await makeService().backfillSource('user-1', 'zoom-connector', WINDOW);

            expect(ingestMock).toHaveBeenCalledWith('user-1', events, {
                historyBefore: watermark,
            });
        });

        it.each([
            ['read before', false, '2026-07-02T00:00:00.000Z'],
            ['never read', true, '2026-07-10T00:00:00.000Z'],
        ])(
            'keeps as new what a part that cannot be read, but was %s, still has to bring',
            async (_name, backfill, expected) => {
                const plugin = addBackfillSource('notion-connector');
                const events = [makeEnvelope('notion-connector', 'old-1')];
                plugin.backfill.mockResolvedValue({ events, complete: true });
                cursorRows.set(cursorKey('user-1', 'notion-connector'), {
                    watermark: new Date('2026-07-20T00:00:00.000Z'),
                });
                userPluginMetadata[EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY] = [
                    {
                        part: 'Orders',
                        reason: 'permission_missing',
                        count: 4,
                        firstFailedAt: '2026-07-10T00:00:00.000Z',
                        lastFailedAt: '2026-07-20T00:00:00.000Z',
                        start: { since: '2026-07-02T00:00:00.000Z', backfill },
                        failedInThisSweep: true,
                    },
                ];

                await makeService().backfillSource('user-1', 'notion-connector', WINDOW);

                expect(ingestMock).toHaveBeenCalledWith('user-1', events, {
                    historyBefore: new Date(expected),
                });
            },
        );

        it('names the parts it could not read, once each, and reads the rest', async () => {
            const plugin = addBackfillSource('notion-connector');
            const notShared = Object.assign(new Error('not shared'), { status: 403 });
            const failedParts = [{ part: 'Orders', error: notShared }];
            const events = [makeEnvelope('notion-connector', 'old-1')];
            plugin.backfill
                .mockResolvedValueOnce({ events: [], failedParts, nextCursor: 'page-2' })
                .mockResolvedValueOnce({ events, failedParts, complete: true });

            const result = await makeService().backfillSource('user-1', 'notion-connector', WINDOW);

            expect(result).toMatchObject({ inserted: 1, complete: true });
            expect(result.stoppedBy).toBeUndefined();
            expect(result.unreadParts).toEqual([{ part: 'Orders', reason: 'permission_missing' }]);
        });

        it('stops at a part whose refusal concerns the whole source, and asks it again later', async () => {
            const plugin = addBackfillSource('notion-connector');
            const slowDown = Object.assign(new Error('slow down'), { status: 429 });
            plugin.backfill
                .mockResolvedValueOnce({ events: [], nextCursor: 'page-2' })
                .mockResolvedValueOnce({
                    events: [],
                    failedParts: [{ part: 'Orders', error: slowDown }],
                    nextCursor: 'page-3',
                });

            const result = await makeService().backfillSource('user-1', 'notion-connector', WINDOW);

            expect(result).toMatchObject({
                complete: false,
                nextCursor: 'page-2',
                stoppedBy: 'rate_limited',
                unreadParts: [],
            });
        });

        it('keeps what was read when the service stops answering, and says why', async () => {
            const plugin = addBackfillSource('zoom-connector');
            const events = [makeEnvelope('zoom-connector', 'old-1')];
            plugin.backfill
                .mockResolvedValueOnce({ events, nextCursor: 'page-2' })
                .mockRejectedValueOnce(Object.assign(new Error('slow down'), { status: 429 }));

            const result = await makeService().backfillSource('user-1', 'zoom-connector', WINDOW);

            expect(result).toMatchObject({
                inserted: 1,
                complete: false,
                nextCursor: 'page-2',
                stoppedBy: 'rate_limited',
            });
        });

        it('says that the settings are missing', async () => {
            const plugin = addBackfillSource('zoom-connector');
            const missing = Object.assign(new Error('no key'), {
                name: 'EventSourceNotConfiguredError',
            });
            plugin.backfill.mockRejectedValue(missing);

            const result = await makeService().backfillSource('user-1', 'zoom-connector', WINDOW);

            expect(result).toMatchObject({ pages: 0, stoppedBy: 'not_configured' });
            expect(result.nextCursor).toBeUndefined();
        });

        describe('when the pages take long', () => {
            beforeEach(() => jest.useFakeTimers());
            afterEach(() => jest.useRealTimers());

            it('begins no page after 25 seconds and hands the position back', async () => {
                const plugin = addBackfillSource('zoom-connector');
                plugin.backfill.mockImplementation(async () => {
                    jest.setSystemTime(Date.now() + 13_000);
                    return { events: [], nextCursor: 'more' };
                });

                const service = makeService();
                const result = await service.backfillSource('user-1', 'zoom-connector', WINDOW);

                expect(plugin.backfill).toHaveBeenCalledTimes(2);
                expect(result).toMatchObject({ pages: 2, complete: false, nextCursor: 'more' });
                expect(result.stoppedBy).toBeUndefined();
            });

            it('takes over the late answer of a page instead of asking again', async () => {
                const plugin = addBackfillSource('zoom-connector');
                let answerLate: (page: object) => void = () => undefined;
                plugin.backfill
                    .mockResolvedValueOnce({ events: [], nextCursor: 'page-2' })
                    .mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)));

                const service = makeService();
                const run = service.backfillSource('user-1', 'zoom-connector', WINDOW);
                await jest.advanceTimersByTimeAsync(50_000);
                const first = await run;
                expect(first).toMatchObject({ pages: 1, nextCursor: 'page-2' });
                expect(first.stoppedBy).toBeUndefined();

                answerLate({ events: [makeEnvelope('zoom-connector', 'old-2')] });
                const second = await service.backfillSource('user-1', 'zoom-connector', {
                    ...WINDOW,
                    cursor: first.nextCursor,
                });
                expect(second).toMatchObject({ inserted: 1, complete: true });
                expect(plugin.backfill).toHaveBeenCalledTimes(2);
            });
        });

        it('tells a source that is off from one that cannot bring in older items', async () => {
            addSource('slack-connector');
            addBackfillSource('zoom-connector');
            const service = makeService();

            expect(await service.backfillAbility('user-1', 'zoom-connector')).toBe('supported');
            expect(await service.backfillAbility('user-1', 'slack-connector')).toBe(
                'not_supported',
            );
            expect(await service.backfillAbility('user-1', 'unknown')).toBe('not_enabled');

            (registry.isPluginEnabledForScope as unknown as jest.Mock).mockResolvedValue(false);
            expect(await service.backfillAbility('user-1', 'zoom-connector')).toBe('not_enabled');
        });

        it('refuses to backfill a plugin the user has not enabled', async () => {
            addBackfillSource('zoom-connector');
            (registry.isPluginEnabledForScope as unknown as jest.Mock).mockResolvedValue(false);

            const result = await makeService().backfillSource('user-1', 'zoom-connector', WINDOW);

            expect(result.supported).toBe(false);
            expect(ingestMock).not.toHaveBeenCalled();
        });

        it('materializes a lazy proxy BEFORE feature-detecting backfill', async () => {
            const real = {
                id: 'lazy-connector',
                capabilities: ['event-source'],
                pullEvents: jest.fn(),
                backfill: jest.fn().mockResolvedValue({ events: [], complete: true }),
            };
            const lazy = {
                id: 'lazy-connector',
                capabilities: ['event-source'],
                __materialize: jest.fn().mockResolvedValue(real),
            };
            registered.push({ plugin: lazy as unknown as FakePlugin, state: 'loaded' });

            const result = await makeService().backfillSource('user-1', 'lazy-connector', WINDOW);

            expect(lazy.__materialize).toHaveBeenCalledTimes(1);
            expect(real.backfill).toHaveBeenCalledTimes(1);
            expect(result.supported).toBe(true);
        });

        it('degrades to an unsupported no-op when the plugin system is not wired', async () => {
            const service = new EventSourcePullService(eventIngestService, cursorRepository);
            const result = await service.backfillSource('user-1', 'zoom-connector', WINDOW);
            expect(result).toMatchObject({ supported: false, pages: 0, complete: false });
        });

        it('does not backfill through a lazy connector whose onLoad fails on this first use', async () => {
            const real = {
                id: 'failing-connector',
                capabilities: ['event-source'],
                pullEvents: jest.fn(),
                backfill: jest.fn().mockResolvedValue({ events: [], complete: true }),
            };
            const entry = {
                plugin: {} as FakePlugin,
                state: 'loaded',
                error: undefined as unknown,
            };
            entry.plugin = {
                id: 'failing-connector',
                capabilities: ['event-source'],
                // The first load resolves; its onLoad failure shows on the entry.
                __materialize: jest.fn(async () => {
                    entry.state = 'error';
                    entry.error = 'onLoad failed';
                    return real;
                }),
            } as unknown as FakePlugin;
            registered.push(entry);

            const result = await makeService().backfillSource(
                'user-1',
                'failing-connector',
                WINDOW,
            );

            expect(real.backfill).not.toHaveBeenCalled();
            expect(result.supported).toBe(false);
        });
    });

    /**
     * F6 — a cold connector loads on its first pull. When its onLoad fails
     * there, the load resolves and the registry entry turns `error`; the eager
     * boot used to find that at boot and skip it. The pull must skip it too.
     */
    it('does not pull through a lazy connector whose onLoad fails on this first use', async () => {
        const real = {
            id: 'failing-puller',
            capabilities: ['event-source'],
            pullEvents: jest.fn().mockResolvedValue({ events: [] }),
        };
        const entry = { plugin: {} as FakePlugin, state: 'loaded', error: undefined as unknown };
        entry.plugin = {
            id: 'failing-puller',
            capabilities: ['event-source'],
            __materialize: jest.fn(async () => {
                entry.state = 'error';
                entry.error = 'onLoad failed';
                return real;
            }),
        } as unknown as FakePlugin;
        registered.push(entry);
        userRows['failing-puller'] = [{ userId: 'user-1', enabled: true }];

        const result = await makeService().pullSources();

        expect(real.pullEvents).not.toHaveBeenCalled();
        expect(result.pulled).toBe(0);
        expect(result.errors).toBe(0);
    });
});
