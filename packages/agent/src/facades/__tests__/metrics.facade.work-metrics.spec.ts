import { WORK_KIND_CAPABILITIES, WORK_METRICS_SOURCE_METRIC_IDS } from '@ever-works/contracts';
import type { IMetricsProviderPlugin, MetricQuery } from '@ever-works/plugin';
import type {
    PluginRegistryService,
    RegisteredPlugin,
} from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import type { WorkPluginRepository } from '../../plugins/repositories/work-plugin.repository';
import type { PluginUsageService } from '../../usage/plugin-usage.service';
import type { BudgetGuardService } from '../../budgets/budget-guard.service';
import type { WorkMetricsReaderService } from '../../work-metrics/work-metrics-reader.service';
import { MetricsFacadeService } from '../metrics.facade';

/** The built-in source `work-metrics`: what a campaign Goal reads. */

const WORK_ID = 'work-1';
const OWNER = { userId: 'user-1' };
const CONVERSIONS: MetricQuery = {
    metricId: 'conversions',
    window: 'month',
    params: { workId: WORK_ID },
};

function metricsPlugin(
    id: string,
    metricIds: string[],
    overrides: Partial<IMetricsProviderPlugin> = {},
): RegisteredPlugin {
    const plugin = {
        id,
        name: id,
        version: '1.0.0',
        category: 'metrics',
        capabilities: ['metrics-provider'],
        settingsSchema: { type: 'object', properties: {} },
        providerName: id,
        onLoad: jest.fn(),
        onUnload: jest.fn(),
        isAvailable: jest.fn().mockReturnValue(true),
        listMetrics: jest.fn().mockResolvedValue(
            metricIds.map((metricId) => ({
                id: metricId,
                label: metricId,
                unit: 'count',
                supportedWindows: ['day', 'week', 'month'],
            })),
        ),
        getMetricValue: jest
            .fn()
            .mockResolvedValue({ value: 25, unit: 'count', at: '2026-12-28T10:00:00.000Z' }),
        ...overrides,
    } as unknown as IMetricsProviderPlugin;
    return {
        plugin,
        manifest: { id, name: `${id} name`, capabilities: ['metrics-provider'] },
        state: 'loaded',
    } as unknown as RegisteredPlugin;
}

function setup(plugins: RegisteredPlugin[] = [], options: { active?: string } = {}) {
    const byId = new Map(plugins.map((entry) => [entry.plugin.id, entry]));
    const registry = {
        get: jest.fn((id: string) => byId.get(id)),
        getByCapability: jest.fn(() => plugins),
        isPluginEnabledForScope: jest.fn(async () => true),
    };
    const settings = { getSettings: jest.fn(async () => ({ propertyId: '42' })) };
    const workPlugins = {
        findActiveByCapability: jest.fn(async () =>
            options.active ? { pluginId: options.active } : null,
        ),
    };
    const usage = { record: jest.fn(async () => null) };
    const budget = { checkBudget: jest.fn(async () => undefined) };
    const reader = {
        findVisibleWork: jest.fn(async (id: string) => (id === WORK_ID ? { id } : null)),
        read: jest.fn(async () => ({ value: 5, unit: 'count', at: '2026-12-28T10:00:00.000Z' })),
        listMetrics: jest.fn(() => []),
    };
    const facade = new MetricsFacadeService(
        registry as unknown as PluginRegistryService,
        settings as unknown as PluginSettingsService,
        workPlugins as unknown as WorkPluginRepository,
        usage as unknown as PluginUsageService,
        budget as unknown as BudgetGuardService,
        undefined,
        reader as unknown as WorkMetricsReaderService,
    );
    return { facade, registry, settings, usage, budget, reader };
}

describe('MetricsFacadeService: the built-in source work-metrics', () => {
    it('knows every metric a campaign Goal may target', () => {
        const campaignMetrics = WORK_KIND_CAPABILITIES.campaign.metrics;
        expect(WORK_METRICS_SOURCE_METRIC_IDS).toEqual(
            expect.arrayContaining([...campaignMetrics]),
        );
    });

    it.each(['agents', 'open-tasks', 'days-active'])(
        'lets the platform count %s without any plugin',
        async (metricId) => {
            const { facade, reader, usage } = setup();
            const query: MetricQuery = { metricId, window: 'month', params: { workId: WORK_ID } };

            const sample = await facade.getMetricValue('work-metrics', query, OWNER);

            expect(sample.value).toBe(5);
            expect(reader.findVisibleWork).toHaveBeenCalledWith(WORK_ID, 'user-1');
            expect(usage.record).not.toHaveBeenCalled();
        },
    );

    it('reads conversions from the analytics plugin of the Work, budget checked and recorded', async () => {
        const analytics = metricsPlugin('ga', ['conversions']);
        const { facade, settings, budget, usage, reader } = setup([analytics]);

        const sample = await facade.getMetricValue('work-metrics', CONVERSIONS, OWNER);

        expect(sample.value).toBe(25);
        expect(analytics.plugin).toMatchObject({ id: 'ga' });
        expect((analytics.plugin as IMetricsProviderPlugin).getMetricValue).toHaveBeenCalledWith(
            { metricId: 'conversions', window: 'month' },
            { propertyId: '42' },
        );
        expect(settings.getSettings).toHaveBeenCalledWith('ga', {
            userId: 'user-1',
            workId: WORK_ID,
            includeSecrets: true,
        });
        expect(budget.checkBudget).toHaveBeenCalledWith(WORK_ID, 'user-1', 'metrics', 'ga');
        expect(usage.record).toHaveBeenCalledWith(
            expect.objectContaining({ workId: WORK_ID, pluginId: 'ga' }),
        );
        expect(reader.read).not.toHaveBeenCalled();
    });

    it('asks the active metrics plugin of the Work first', async () => {
        const first = metricsPlugin('first', ['conversions']);
        const active = metricsPlugin('active', ['conversions']);
        const { facade } = setup([first, active], { active: 'active' });

        const status = await facade.getWorkMetricStatus(CONVERSIONS, OWNER);

        expect(status).toMatchObject({ state: 'ready', providerName: 'active name' });
    });

    it.each([
        ['no metrics plugin is enabled', []],
        ['the plugin counts something else', [metricsPlugin('payments', ['income'])]],
        [
            'the plugin has no settings yet',
            [metricsPlugin('ga', ['conversions'], { isAvailable: () => false })],
        ],
    ])('says to connect analytics when %s', async (_case, plugins) => {
        const { facade, reader } = setup(plugins);

        await expect(
            facade.getMetricValue('work-metrics', CONVERSIONS, OWNER),
        ).rejects.toMatchObject({
            status: 409,
            response: {
                code: 'analyticsNotConnected',
                message: expect.stringContaining('Connect analytics to measure conversions'),
            },
        });
        expect(await facade.getWorkMetricStatus(CONVERSIONS, OWNER)).toMatchObject({
            state: 'analyticsNotConnected',
            workId: WORK_ID,
        });
        expect(reader.read).not.toHaveBeenCalled();
    });

    it('names the windows the plugin counts over when the Goal asks for another one', async () => {
        const { facade } = setup([metricsPlugin('ga', ['conversions'])]);
        const query: MetricQuery = { ...CONVERSIONS, window: 'total' };

        await expect(facade.getMetricValue('work-metrics', query, OWNER)).rejects.toMatchObject({
            status: 400,
            response: { code: 'windowNotSupported' },
        });
        expect(await facade.getWorkMetricStatus(query, OWNER)).toMatchObject({
            state: 'windowNotSupported',
            supportedWindows: ['day', 'week', 'month'],
        });
    });

    it.each([
        ['workUnavailable', 404, { ...CONVERSIONS, params: { workId: 'somebody-elses' } }],
        ['workMissing', 400, { metricId: 'agents', window: 'month' }],
        ['metricUnknown', 400, { ...CONVERSIONS, metricId: 'income' }],
    ] as Array<[string, number, MetricQuery]>)(
        'refuses with %s before it looks for a plugin',
        async (code, status, query) => {
            const { facade, registry } = setup([metricsPlugin('ga', ['conversions'])]);

            await expect(facade.getMetricValue('work-metrics', query, OWNER)).rejects.toMatchObject(
                { status, response: { code } },
            );
            expect(registry.getByCapability).not.toHaveBeenCalled();
        },
    );

    describe('a plugin with an address of its own', () => {
        const ACCOUNT = { apiHost: 'https://eu.example.com', apiKey: 'account-key' };
        const ON_WORK = { apiHost: 'https://work.example.com', conversionEvent: 'demo_booked' };

        async function settingsSent(workSettings: Record<string, unknown>) {
            const analytics = metricsPlugin('product-analytics', ['conversions'], {
                settingsSchema: {
                    type: 'object',
                    properties: {
                        apiHost: { type: 'string', format: 'uri' },
                        apiKey: { type: 'string', 'x-secret': true },
                        conversionEvent: { type: 'string' },
                    },
                },
            });
            const { facade, settings } = setup([analytics]);
            settings.getSettings.mockImplementation((async (
                _pluginId: string,
                scope: { workId?: string },
            ) => (scope.workId ? { ...ACCOUNT, ...workSettings } : ACCOUNT)) as never);

            await facade.getMetricValue('work-metrics', CONVERSIONS, OWNER);

            const { getMetricValue } = analytics.plugin as IMetricsProviderPlugin;
            return (getMetricValue as jest.Mock).mock.calls[0][1];
        }

        it('uses the address of the account when the key is the one of the account', async () => {
            expect(await settingsSent(ON_WORK)).toEqual({
                apiHost: 'https://eu.example.com',
                apiKey: 'account-key',
                conversionEvent: 'demo_booked',
            });
        });

        it('uses the address of the account when the Work leaves the key empty', async () => {
            expect(await settingsSent({ ...ON_WORK, apiKey: '' })).toMatchObject({
                apiHost: 'https://eu.example.com',
            });
        });

        it('uses the address of the Work when the Work has its own key', async () => {
            const own = { ...ON_WORK, apiKey: 'work-key' };
            expect(await settingsSent(own)).toEqual(own);
        });
    });
});
