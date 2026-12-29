'use client';

import { Suspense, use } from 'react';
import { Work } from '@/lib/api/types-only';
import { cn } from '@/lib/utils/cn';
import { getGenerationStatusConfig } from '@/lib/utils/generation-status';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { getPermissions } from '@/lib/permissions';
import { useWorkDetail } from '../WorkDetailContext';
import {
    getWorkCapabilities,
    WORK_METRIC_DEFINITIONS,
    type AppRuntimeState,
    type WorkMetricId,
    type WorkMetricState,
    type WorkMetricUnavailableReason,
    type WorkMetricValue,
    type WorkMetricsResponse,
} from '@ever-works/contracts';
import { WORK_METRIC_PRESENTATION } from './work-metric-presentation';
import { resolveWorkMetrics } from './resolve-work-metrics';
import { workMetricHref, type WorkMetricLinkContext } from './work-metric-links';
import { appRuntimeStateLabel } from './AppHealthCard';

interface WorkStatsProps {
    work: Work;
    itemsCount: number;
    categoriesCount: number;
    tagsCount: number;
    comparisonsCount: number;
    /** The numbers the server counts; `null` when they could not be read. */
    serverMetrics?: WorkMetricsResponse | null;
    /**
     * The state of an App, `null` when it could not be read. An App has no address on its Work, so
     * without it the tile would call a live App "not deployed". Its tile alone waits for the answer.
     */
    appState?: Promise<AppRuntimeState | null>;
}

const NUMBER_SIZE = 'text-xl sm:text-2xl';

/**
 * A status is a word, and a tile can be as narrow as 170px. A word that is too long for its tile gets
 * smaller, so that the German "Abgebrochen" stays in one piece. A bold letter is about 0.64em wide,
 * and the padding and borders beside the text take 42px.
 */
const LONG_STATUS_SIZE =
    '[--largest-size:1.25rem] text-[length:clamp(1rem,calc((100cqi-42px)/(var(--letters)*0.64)),var(--largest-size))] leading-[calc(4/3)]';
const STATUS_SIZE = `${LONG_STATUS_SIZE} sm:[--largest-size:1.5rem]`;

/** Marks above or below a letter take no room of their own. */
function countLettersOfLongestWord(text: string): number {
    const words = text.replace(/\p{M}/gu, '').split(/\s+/);
    return Math.max(...words.map((word) => word.length));
}

interface StatCardProps {
    title: string;
    value: string | number;
    icon: React.ReactNode;
    iconColor: string;
    className?: string;
    valueSize?: string;
    valueStyle?: React.CSSProperties;
    /** Stable id for e2e selectors; also keys the React list. */
    metricId?: WorkMetricId;
    /** Shown under the value when the metric could not be resolved. */
    hint?: string;
    /** The list behind the number or, when there is a hint, the place to act on it. */
    href?: string | null;
}

/** Stretched over the tile, so the whole tile opens the list. */
const TILE_LINK =
    "after:absolute after:inset-0 after:rounded-sm after:content-[''] hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary";
const HINT_LINK = 'text-primary hover:underline dark:text-primary-dark';

function StatTitle({ title, hint, href }: Pick<StatCardProps, 'title' | 'hint' | 'href'>) {
    if (hint || !href) return title;
    return (
        <Link href={href} className={TILE_LINK}>
            {title}
        </Link>
    );
}

function StatHint({ hint, href }: Pick<StatCardProps, 'hint' | 'href'>) {
    if (!href) return hint;
    return (
        <Link href={href} className={HINT_LINK}>
            {hint}
        </Link>
    );
}

function StatCard({
    title,
    value,
    icon,
    iconColor,
    className,
    valueSize = NUMBER_SIZE,
    valueStyle,
    metricId,
    hint,
    href,
}: StatCardProps) {
    return (
        <div
            className={cn(
                '@container rounded-lg p-1',
                'bg-card/10 dark:bg-card-primary-dark/30',
                'border border-card-border dark:border-border-secondary-dark',
                'w-full',
                'min-w-0',
            )}
            data-testid={metricId ? `work-stat-tile-${metricId}` : undefined}
        >
            <div
                className={cn(
                    'relative rounded-sm overflow-hidden h-full',
                    'min-w-0',
                    'bg-card dark:bg-card-primary-dark',
                    'border border-card-border dark:border-border-dark',
                    'px-3 py-2 sm:px-5 sm:py-2',
                )}
            >
                <p className="pe-5 text-xs sm:text-sm text-text-muted dark:text-text-muted-dark break-words hyphens-auto">
                    <StatTitle title={title} hint={hint} href={href} />
                </p>
                <p
                    className={cn(
                        'font-bold text-text dark:text-text-dark mt-2 break-words hyphens-auto whitespace-normal',
                        valueSize,
                        className,
                    )}
                    style={valueStyle}
                    data-testid={metricId ? `work-stat-value-${metricId}` : undefined}
                >
                    {value}
                </p>
                {hint && (
                    <p className="mt-0.5 text-[11px] leading-tight text-text-muted dark:text-text-muted-dark">
                        <StatHint hint={hint} href={href} />
                    </p>
                )}

                <div className="absolute top-2 sm:top-3 end-2 sm:end-3">
                    <span className={cn(iconColor, 'block')}>{icon}</span>
                </div>
            </div>
        </div>
    );
}

/** The size of a value that is a word, see `LONG_STATUS_SIZE`. */
function lettersStyle(label: string) {
    return { '--letters': countLettersOfLongestWord(label) } as React.CSSProperties;
}

function getGenerationStatusStat(
    work: Work,
    t: ReturnType<typeof useTranslations>,
    tStatus: ReturnType<typeof useTranslations>,
) {
    const hasWarnings = !!work.generateStatus?.warnings?.length;
    const config = getGenerationStatusConfig(work.generateStatus?.status, { hasWarnings });
    const Icon = config.icon;
    const label = tStatus(config.labelKey);

    return {
        title: t('generationStatus'),
        value: label,
        icon: <Icon className={cn('w-3 h-3 sm:w-4 sm:h-4', config.animate && 'animate-spin')} />,
        iconColor: config.stat.iconColor,
        valueSize: config.labelKey === 'generatedWithWarnings' ? LONG_STATUS_SIZE : STATUS_SIZE,
        valueStyle: lettersStyle(label),
    };
}

interface MetricTileProps extends Pick<StatCardProps, 'valueSize' | 'valueStyle'> {
    metric: WorkMetricValue;
    linkContext: WorkMetricLinkContext;
}

function MetricTile({ metric, linkContext, valueSize, valueStyle }: MetricTileProps) {
    const t = useTranslations('dashboard.workDetail.stats');
    const definition = WORK_METRIC_DEFINITIONS[metric.id];
    const presentation = WORK_METRIC_PRESENTATION[metric.id];
    const Icon = presentation.icon;
    const unavailable = metric.state !== 'ok';

    return (
        <StatCard
            metricId={metric.id}
            title={t(definition.labelKey)}
            // An unresolved metric shows an em-dash, never a fabricated 0:
            // "no data yet" and "zero" are different claims.
            value={unavailable ? '—' : (metric.value ?? '—')}
            hint={unavailable ? t(hintKeyOf(metric)) : undefined}
            href={workMetricHref(metric, linkContext)}
            icon={<Icon className="w-3 h-3 sm:w-4 sm:h-4" />}
            iconColor={unavailable ? 'text-text-muted' : presentation.iconColor}
            className={unavailable ? 'text-text-muted dark:text-text-muted-dark' : undefined}
            valueSize={valueSize}
            valueStyle={valueStyle}
        />
    );
}

interface AppDeployStatusTileProps {
    appState: Promise<AppRuntimeState | null>;
    linkContext: WorkMetricLinkContext;
}

function AppDeployStatusTile({ appState, linkContext }: AppDeployStatusTileProps) {
    const t = useTranslations('dashboard.workDetail.appDeploy.status');
    const state = use(appState);
    if (state === null) {
        return (
            <MetricTile
                metric={{ id: 'deploy-status', state: 'error' }}
                linkContext={linkContext}
            />
        );
    }

    const labelKey = appRuntimeStateLabel(state);
    if (labelKey === 'notDeployed') {
        return (
            <MetricTile
                metric={{ id: 'deploy-status', state: 'not_deployed' }}
                linkContext={linkContext}
            />
        );
    }

    const label = t(labelKey);
    return (
        <MetricTile
            metric={{ id: 'deploy-status', state: 'ok', value: label }}
            linkContext={linkContext}
            valueSize={STATUS_SIZE}
            valueStyle={lettersStyle(label)}
        />
    );
}

/**
 * Which tiles a Work shows depends on what kind of Work it is.
 *
 * Every Work used to render the same five directory-shaped tiles, so a
 * Landing Page reported "Total Items: 0 / Categories: 0 / Comparisons: 0"
 * forever — three numbers that can never become anything else. The tile set
 * now comes from the shared capability registry
 * (`getWorkCapabilities(kind).metrics`).
 *
 * `default`-kind Works — which is effectively the entire installed base —
 * keep exactly the previous five tiles, in the previous order.
 */
export function WorkStats({
    categoriesCount,
    itemsCount,
    tagsCount,
    comparisonsCount,
    work,
    serverMetrics = null,
    appState,
}: WorkStatsProps) {
    const t = useTranslations('dashboard.workDetail.stats');
    const tStatus = useTranslations('dashboard.workDetail.status');
    const { work: syncedWork } = useWorkDetail();
    const statusWork = syncedWork.id === work.id ? syncedWork : work;

    const metricIds = getWorkCapabilities(work.kind).metrics;
    const generationStat = getGenerationStatusStat(statusWork, t, tStatus);

    const values = resolveWorkMetrics(metricIds, {
        itemsCount,
        categoriesCount,
        tagsCount,
        comparisonsCount,
        createdAt: work.createdAt,
        hasDeployment: Boolean(work.website),
        generationStatusLabel: String(generationStat.value),
        deployStatusLabel: t('states.live'),
        serverMetrics: serverMetrics?.metrics ?? null,
    });
    const linkContext = {
        workId: work.id,
        organizationId: serverMetrics?.organizationId ?? null,
        isInOrganization: Boolean(work.organizationId),
        permissions: getPermissions(work.userRole),
    };

    return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4 w-full h-auto">
            {values.map((metric) => {
                // The generation-status tile keeps its bespoke status icon,
                // colour and small-text treatment.
                if (metric.id === 'generation-status') {
                    return (
                        <StatCard
                            key={metric.id}
                            metricId={metric.id}
                            title={generationStat.title}
                            value={generationStat.value}
                            icon={generationStat.icon}
                            iconColor={generationStat.iconColor}
                            valueSize={generationStat.valueSize}
                            valueStyle={generationStat.valueStyle}
                        />
                    );
                }

                if (metric.id === 'deploy-status' && appState) {
                    const waiting: WorkMetricValue = { id: metric.id, state: 'ok' };
                    return (
                        <Suspense
                            key={metric.id}
                            fallback={<MetricTile metric={waiting} linkContext={linkContext} />}
                        >
                            <AppDeployStatusTile appState={appState} linkContext={linkContext} />
                        </Suspense>
                    );
                }

                return <MetricTile key={metric.id} metric={metric} linkContext={linkContext} />;
            })}
        </div>
    );
}

type UnavailableState = Exclude<WorkMetricState, 'ok'>;

/**
 * Maps an unresolved metric state to its `stats.states.*` message key.
 *
 * The value type is a literal union, not `string`, so next-intl can still
 * verify the composed key against the message catalogue.
 */
const STATE_HINT_KEY: Record<
    UnavailableState,
    'states.notConfigured' | 'states.notDeployed' | 'states.notGenerated' | 'states.unavailable'
> = {
    not_configured: 'states.notConfigured',
    not_deployed: 'states.notDeployed',
    not_generated: 'states.notGenerated',
    error: 'states.unavailable',
};

/** What the server knows about a missing number says more than its state. */
const REASON_HINT_KEY: Record<
    WorkMetricUnavailableReason,
    'states.readFailed' | 'states.organizationMissing' | 'states.keptBySite'
> = {
    readFailed: 'states.readFailed',
    organizationMissing: 'states.organizationMissing',
    keptBySite: 'states.keptBySite',
};

function hintKeyOf(metric: WorkMetricValue) {
    const reasonKey = metric.reason && REASON_HINT_KEY[metric.reason];
    return reasonKey ?? STATE_HINT_KEY[metric.state as UnavailableState];
}
