import { Injectable, Logger, Optional } from '@nestjs/common';
import pick from 'lodash/pick';
import type {
    FacadeOptions,
    IMetricsProviderPlugin,
    MetricDescriptor,
    MetricQuery,
    MetricSample,
} from '@ever-works/plugin';
import { PLUGIN_CAPABILITIES } from '@ever-works/plugin';
import {
    WORK_METRICS_SOURCE_ID,
    isWorkMetricsSourceMetricId,
    type WorkMetricsSourceProblem,
    type WorkMetricsSourceStatus,
} from '@ever-works/contracts';
import {
    PluginRegistryService,
    type RegisteredPlugin,
} from '../plugins/services/plugin-registry.service';
import { PluginSettingsService } from '../plugins/services/plugin-settings.service';
import { WorkPluginRepository } from '../plugins/repositories/work-plugin.repository';
import { PluginUsageService } from '../usage/plugin-usage.service';
import { BudgetGuardService } from '../budgets/budget-guard.service';
import { AccountBudgetGuardService } from '../budgets/account-budget-guard.service';
import { PluginUsageCapability } from '@src/entities/plugin-usage-event.entity';
import type { Work } from '../entities/work.entity';
import { addressSettingKeys, usesInheritedSecret } from '../work-metrics/analytics-address';
import {
    WorkMetricsReaderService,
    type PlatformWorkMetricId,
} from '../work-metrics/work-metrics-reader.service';
import { workMetricsRefusal, type WorkMetricAnalytics } from '../work-metrics/work-metrics-refusal';
import { BaseFacadeService, FacadeError } from './base.facade';

export class MetricsFacadeError extends FacadeError {
    constructor(message: string, operation: string, provider?: string, cause?: Error) {
        super(message, operation, provider, cause);
        this.name = 'MetricsFacadeError';
    }
}

/** What a read of one Work number needs, or the problem that stops it. */
interface WorkMetricPlan {
    readonly problem?: WorkMetricsSourceProblem;
    readonly workId: string | null;
    readonly work?: Work;
    /** The plugin that counts the metric; absent when the platform counts it itself. */
    readonly analytics?: WorkMetricAnalytics;
}

/** Work numbers only an analytics plugin can count. */
const ANALYTICS_WORK_METRIC_IDS: readonly string[] = ['conversions'];

function workIdOf(query: MetricQuery): string | null {
    const workId = query.params?.workId;
    if (typeof workId !== 'string') return null;
    return workId.trim() || null;
}

/** The query as the analytics plugin gets it: `workId` is the platform's own parameter. */
function analyticsQueryOf(query: MetricQuery): MetricQuery {
    const params = { ...query.params };
    delete params.workId;
    const analyticsQuery: MetricQuery = { metricId: query.metricId, window: query.window };
    if (query.windowAnchor !== undefined) analyticsQuery.windowAnchor = query.windowAnchor;
    if (Object.keys(params).length > 0) analyticsQuery.params = params;
    return analyticsQuery;
}

/**
 * Goals feature — PR-7 (metrics-provider capability).
 *
 * Routes read-only metric reads through enabled `metrics-provider`
 * plugins (custom-http, Stripe; PostHog + Google Analytics in PR-9).
 * From PR-8 on, Goal evaluation consumes this facade to check targets
 * like "$100/day balance" or "$1000/month income".
 *
 * Unlike TasksFacadeService (single active provider per scope),
 * MULTIPLE metrics providers can be enabled at once — a Goal may read
 * Stripe income while another reads a custom HTTP counter. Every
 * method therefore takes an explicit `pluginId`; when it is undefined
 * the normal resolution chain applies (providerOverride > work active >
 * defaultForCapabilities > first enabled).
 *
 * EW-602 integration:
 *   - `getMetricValue` is budget-guarded via BudgetGuardService BEFORE
 *     the provider call (capability `metrics`).
 *   - Every provider call records a `plugin_usage_events` row with
 *     capability `metrics`, best-effort (a failed write never breaks
 *     the read).
 *
 * The plugin id `work-metrics` is built in and names no plugin: it answers
 * with the numbers of one Work (`params.workId`). The platform counts
 * agents, open tasks and days active itself; `conversions` goes to the
 * analytics plugin connected to that Work, through the same guarded and
 * metered path as any other plugin read.
 */
@Injectable()
export class MetricsFacadeService extends BaseFacadeService {
    protected readonly logger = new Logger(MetricsFacadeService.name);
    protected readonly CAPABILITY = PLUGIN_CAPABILITIES.METRICS_PROVIDER;

    constructor(
        registry: PluginRegistryService,
        settingsService: PluginSettingsService,
        @Optional() workPluginRepository?: WorkPluginRepository,
        @Optional() private readonly pluginUsageService?: PluginUsageService,
        @Optional() private readonly budgetGuard?: BudgetGuardService,
        @Optional() private readonly accountBudgetGuard?: AccountBudgetGuardService,
        // Appended LAST + @Optional(): without it `work-metrics` is an unknown plugin id.
        @Optional() private readonly workMetrics?: WorkMetricsReaderService,
    ) {
        super(registry, settingsService, workPluginRepository);
    }

    /**
     * Enumerate the metrics a provider can serve.
     *
     * @param pluginId - Metrics provider plugin id (e.g. `'stripe'`,
     *   `'custom-http'`). When undefined, resolves the default enabled
     *   provider for the (work, user) scope.
     */
    async listMetrics(
        pluginId: string | undefined,
        facadeOptions: FacadeOptions,
    ): Promise<MetricDescriptor[]> {
        if (pluginId === WORK_METRICS_SOURCE_ID && this.workMetrics) {
            return this.workMetrics.listMetrics();
        }
        const plugin = await this.resolveProvider(pluginId, facadeOptions);
        const settings = await this.getResolvedSettings(plugin.id, facadeOptions);

        let descriptors: MetricDescriptor[];
        try {
            descriptors = await plugin.listMetrics(settings);
        } catch (error) {
            throw this.toFacadeError(error, 'listMetrics', plugin.id);
        }

        // Discovery calls are free — record units only, no cost.
        await this.recordUsage(plugin.id, facadeOptions, 0, undefined, {
            operation: 'listMetrics',
            metricCount: descriptors.length,
        });

        return descriptors;
    }

    /**
     * Read one metric value from a provider. Budget-guarded (EW-602)
     * before the provider is invoked.
     *
     * @param pluginId - Metrics provider plugin id; undefined resolves
     *   the default enabled provider for the (work, user) scope.
     */
    async getMetricValue(
        pluginId: string | undefined,
        query: MetricQuery,
        facadeOptions: FacadeOptions,
    ): Promise<MetricSample> {
        if (pluginId === WORK_METRICS_SOURCE_ID && this.workMetrics) {
            return this.getWorkMetricValue(this.workMetrics, query, facadeOptions);
        }
        const plugin = await this.resolveProvider(pluginId, facadeOptions);

        if (facadeOptions.userId) {
            await this.accountBudgetGuard?.assertCanPayFor(facadeOptions.userId, plugin);
        }
        if (this.budgetGuard && facadeOptions.workId && facadeOptions.userId) {
            await this.budgetGuard.checkBudget(
                facadeOptions.workId,
                facadeOptions.userId,
                PluginUsageCapability.METRICS,
                plugin.id,
            );
        }

        const settings = await this.getResolvedSettings(plugin.id, facadeOptions);

        let sample: MetricSample;
        try {
            sample = await plugin.getMetricValue(query, settings);
        } catch (error) {
            throw this.toFacadeError(error, 'getMetricValue', plugin.id);
        }

        const pricing = (await plugin.getPricing?.()) ?? null;
        await this.recordUsage(
            plugin.id,
            facadeOptions,
            pricing?.costPerCallCents ?? 0,
            pricing?.currency,
            {
                operation: 'getMetricValue',
                metricId: query.metricId,
                window: query.window,
            },
        );

        return sample;
    }

    /**
     * Whether a Work number can be read now, and by which plugin. Reads no metric, so it is free
     * and leaves no usage row.
     */
    async getWorkMetricStatus(
        query: MetricQuery,
        facadeOptions: FacadeOptions,
    ): Promise<WorkMetricsSourceStatus> {
        if (!this.workMetrics) {
            return { state: 'notChecked', workId: null, providerName: null, supportedWindows: [] };
        }
        const plan = await this.planWorkMetric(this.workMetrics, query, facadeOptions);
        return {
            state: plan.problem ?? 'ready',
            workId: plan.workId,
            providerName: plan.analytics?.name ?? null,
            supportedWindows: plan.analytics?.supportedWindows ?? [],
        };
    }

    private async getWorkMetricValue(
        reader: WorkMetricsReaderService,
        query: MetricQuery,
        facadeOptions: FacadeOptions,
    ): Promise<MetricSample> {
        const plan = await this.planWorkMetric(reader, query, facadeOptions);
        if (plan.problem) {
            throw workMetricsRefusal(plan.problem, query, plan.analytics ?? null);
        }
        if (plan.analytics) {
            return this.getMetricValue(plan.analytics.pluginId, analyticsQueryOf(query), {
                ...facadeOptions,
                workId: plan.workId,
            });
        }
        return reader.read(query.metricId as PlatformWorkMetricId, plan.work);
    }

    private async planWorkMetric(
        reader: WorkMetricsReaderService,
        query: MetricQuery,
        facadeOptions: FacadeOptions,
    ): Promise<WorkMetricPlan> {
        const workId = workIdOf(query);
        if (!isWorkMetricsSourceMetricId(query.metricId)) {
            return { problem: 'metricUnknown', workId };
        }
        if (!workId) return { problem: 'workMissing', workId };

        const work = await reader.findVisibleWork(workId, facadeOptions.userId);
        if (!work) return { problem: 'workUnavailable', workId };
        if (!ANALYTICS_WORK_METRIC_IDS.includes(query.metricId)) return { workId, work };

        const analytics = await this.findAnalyticsFor(query, { ...facadeOptions, workId });
        if (!analytics) return { problem: 'analyticsNotConnected', workId, work };
        if (!analytics.supportedWindows.includes(query.window)) {
            return { problem: 'windowNotSupported', workId, work, analytics };
        }
        return { workId, work, analytics };
    }

    /**
     * The plugin that counts `query.metricId` for the Work: enabled there, with its settings filled
     * in. The Work's active metrics plugin is asked first. One that counts the metric over other
     * windows only is the answer when no plugin offers the asked one.
     */
    private async findAnalyticsFor(
        query: MetricQuery,
        workOptions: FacadeOptions,
    ): Promise<WorkMetricAnalytics | null> {
        let otherWindows: WorkMetricAnalytics | null = null;
        for (const candidate of await this.metricsPluginsOf(workOptions)) {
            const analytics = await this.describeAnalytics(candidate, query.metricId, workOptions);
            if (!analytics) continue;
            if (analytics.supportedWindows.includes(query.window)) return analytics;
            otherWindows = otherWindows ?? analytics;
        }
        return otherWindows;
    }

    private async metricsPluginsOf(workOptions: FacadeOptions): Promise<RegisteredPlugin[]> {
        const plugins = await this.getEnabledPlugins(workOptions.workId, workOptions.userId);
        // The built-in source owns this id: a plugin that took it would send the read back here.
        const enabled = plugins.filter((entry) => entry.plugin.id !== WORK_METRICS_SOURCE_ID);
        const active = await this.findActivePluginForWork(workOptions.workId);
        if (!active) return enabled;
        const first = enabled.filter((entry) => entry.plugin.id === active.plugin.id);
        const others = enabled.filter((entry) => entry.plugin.id !== active.plugin.id);
        return [...first, ...others];
    }

    /** What the plugin says about the metric; `null` when it can't count it for this Work. */
    private async describeAnalytics(
        candidate: RegisteredPlugin,
        metricId: string,
        workOptions: FacadeOptions,
    ): Promise<WorkMetricAnalytics | null> {
        const pluginId = candidate.plugin.id;
        try {
            const plugin = await this.resolveProvider(pluginId, workOptions);
            const settings = await this.getResolvedSettings(pluginId, workOptions);
            const isConfigured = plugin.isAvailable?.(settings) ?? true;
            if (!isConfigured) return null;

            const descriptors = await plugin.listMetrics(settings);
            const descriptor = descriptors.find((entry) => entry.id === metricId);
            if (!descriptor) return null;
            return {
                pluginId,
                name: candidate.manifest.name ?? pluginId,
                supportedWindows: descriptor.supportedWindows,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn(
                `Metrics plugin '${pluginId}' could not say whether it counts '${metricId}': ${message}`,
            );
            return null;
        }
    }

    /**
     * A secret goes only to the address saved with it. When the key of a metrics plugin doesn't
     * come from the Work, the address set on the Work is not used either.
     */
    protected override async getResolvedSettings(
        pluginId: string,
        options: FacadeOptions,
    ): Promise<Record<string, unknown>> {
        const settings = await super.getResolvedSettings(pluginId, options);
        const schema = this.registry.get(pluginId)?.plugin.settingsSchema;
        const addressKeys = addressSettingKeys(schema);
        if (!options.workId || addressKeys.length === 0) return settings;

        const inherited = await super.getResolvedSettings(pluginId, {
            ...options,
            workId: undefined,
        });
        if (!usesInheritedSecret(schema, settings, inherited)) return settings;
        return { ...settings, ...pick(inherited, addressKeys) };
    }

    private async resolveProvider(
        pluginId: string | undefined,
        facadeOptions: FacadeOptions,
    ): Promise<IMetricsProviderPlugin> {
        // An explicit pluginId behaves exactly like a provider override:
        // it must be a loaded `metrics-provider` plugin enabled for the
        // scope, otherwise ProviderNotFoundError.
        return this.resolvePlugin<IMetricsProviderPlugin>(
            pluginId ?? facadeOptions.providerOverride,
            facadeOptions.userId,
            facadeOptions.workId,
        );
    }

    /**
     * Map arbitrary plugin failures into the facade error family.
     * FacadeError subclasses (NoProviderError, ProviderNotFoundError,
     * nested facade errors) pass through untouched; budget exceptions
     * are thrown before the try block and never reach here.
     */
    private toFacadeError(error: unknown, operation: string, pluginId: string): FacadeError {
        if (error instanceof FacadeError) {
            return error;
        }
        const cause = error instanceof Error ? error : new Error(String(error));
        return new MetricsFacadeError(
            `Metrics provider '${pluginId}' failed during ${operation}: ${cause.message}`,
            operation,
            pluginId,
            cause,
        );
    }

    // Best-effort usage recording — PluginUsageService.record never
    // throws, but guard the optional injection too.
    private async recordUsage(
        pluginId: string,
        facadeOptions: FacadeOptions,
        costCents: number,
        currency: string | undefined,
        metadata: Record<string, unknown>,
    ): Promise<void> {
        // Build the record explicitly rather than passing `currency: undefined`
        // through — omit the key when unknown (free/discovery calls, or
        // providers with no pricing). Explicit assignment, NOT a conditional
        // spread (`...cond && {}`), per the DTS conditional-spread gotcha.
        const record: Parameters<NonNullable<typeof this.pluginUsageService>['record']>[0] = {
            workId: facadeOptions.workId,
            userId: facadeOptions.userId,
            // Phase 15.6 — Agent/Task attribution propagation.
            agentId: facadeOptions.agentId,
            taskId: facadeOptions.taskId,
            // Wave 9 M2 — per-run cost attribution.
            runId: facadeOptions.runId,
            pluginId,
            capability: PluginUsageCapability.METRICS,
            units: 1,
            costCents,
            metadata,
        };
        if (currency !== undefined) {
            record.currency = currency;
        }
        await this.pluginUsageService?.record(record);
    }
}
