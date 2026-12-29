'use client';

import { useTranslations } from 'next-intl';
import {
    AlertTriangle,
    CheckCircle2,
    CircleDashed,
    ExternalLink,
    Loader2,
    PauseCircle,
    Unplug,
    XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppRuntimeState } from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import type { AppStatusView } from '@/lib/api/app-runtime.types';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import { minutesSince, useClientNow, withinHours } from '../deploy/app/app-ops-format';
import { isAppStatusBusy } from '../deploy/app/useAppStatusPoll';

export interface AppHealthCardProps {
    workId: string;
    /** `null` when `GET app-status` could not be read. */
    status: AppStatusView | null;
    /** Whether the member can open the Deploy tab: it answers "not found" to a viewer. */
    canDeploy: boolean;
}

/** FR-46: an observation older than this names its age. */
const STALE_MINUTES = 3;
const OUT_OF_MEMORY_HOURS = 24;

const FAILED_DEPLOYMENT_STATES = new Set(['ERROR', 'TIMEOUT']);

const NEUTRAL_CARD =
    'border-card-border dark:border-border-secondary-dark bg-card dark:bg-transparent';
const RED_CARD = 'border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/20';
const AMBER_CARD = 'border-amber-300/70 bg-amber-50 dark:border-amber-400/30 dark:bg-amber-400/10';

const NEUTRAL_CHIP = 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300';
const GREEN_CHIP = 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300';
const RED_CHIP = 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300';
const AMBER_CHIP = 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300';

interface StatePresentation {
    label: 'notDeployed' | 'live' | 'degraded' | 'down' | 'unreachable' | 'paused' | 'deleting';
    icon: LucideIcon;
    chip: string;
    card: string;
    problem?: 'degraded' | 'down' | 'unreachable';
}

const PRESENTATION: Record<AppRuntimeState, StatePresentation> = {
    'not-deployed': {
        label: 'notDeployed',
        icon: CircleDashed,
        chip: NEUTRAL_CHIP,
        card: NEUTRAL_CARD,
    },
    live: { label: 'live', icon: CheckCircle2, chip: GREEN_CHIP, card: NEUTRAL_CARD },
    degraded: {
        label: 'degraded',
        icon: AlertTriangle,
        chip: AMBER_CHIP,
        card: AMBER_CARD,
        problem: 'degraded',
    },
    down: { label: 'down', icon: XCircle, chip: RED_CHIP, card: RED_CARD, problem: 'down' },
    unreachable: {
        label: 'unreachable',
        icon: Unplug,
        chip: AMBER_CHIP,
        card: AMBER_CARD,
        problem: 'unreachable',
    },
    paused: { label: 'paused', icon: PauseCircle, chip: NEUTRAL_CHIP, card: NEUTRAL_CARD },
    deleting: { label: 'deleting', icon: Loader2, chip: NEUTRAL_CHIP, card: NEUTRAL_CARD },
};

const SECONDARY_TEXT = 'text-sm text-text-secondary dark:text-text-secondary-dark';
const EXTERNAL_LINK =
    'inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline dark:text-primary-dark';

/**
 * APW-06 T40 (spec §6.6, S10, FR-44): is the App live, healthy, and where. It reads the same
 * `GET app-status` answer as the Deploy tab, once per page load, and offers no action of its own.
 */
export function AppHealthCard({ workId, status, canDeploy }: AppHealthCardProps) {
    const t = useTranslations('dashboard.workDetail.appHealth');
    const presentation = status ? presentationOf(status.state) : null;

    return (
        <section
            aria-labelledby="app-health-title"
            data-testid="app-health-card"
            data-state={status?.state ?? 'unavailable'}
            className={cn('space-y-3 rounded-lg border p-4', presentation?.card ?? NEUTRAL_CARD)}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3
                    id="app-health-title"
                    className="text-sm font-semibold text-text dark:text-text-dark"
                >
                    {t('title')}
                </h3>
                {canDeploy && (
                    <Link
                        href={ROUTES.DASHBOARD_WORK_DEPLOY(workId)}
                        className="text-sm font-medium text-primary hover:underline dark:text-primary-dark"
                    >
                        {t('openDeploy')}
                    </Link>
                )}
            </div>

            {!status && <p className={SECONDARY_TEXT}>{t('unavailable')}</p>}
            {status && presentation && (
                <AppHealthDetails status={status} presentation={presentation} />
            )}
        </section>
    );
}

/** Holds the place of the card while `GET app-status` is read. */
export function AppHealthCardLoading() {
    const t = useTranslations('dashboard.workDetail.appHealth');
    return (
        <section
            aria-busy="true"
            data-testid="app-health-loading"
            className={cn('space-y-3 rounded-lg border p-4', NEUTRAL_CARD)}
        >
            <h3 className="text-sm font-semibold text-text dark:text-text-dark">{t('title')}</h3>
            <div
                aria-hidden="true"
                className="h-5 w-1/2 animate-pulse rounded bg-surface-secondary dark:bg-surface-secondary-dark"
            />
        </section>
    );
}

function AppHealthDetails({
    status,
    presentation,
}: {
    status: AppStatusView;
    presentation: StatePresentation;
}) {
    const t = useTranslations('dashboard.workDetail.appHealth');
    const tDeploy = useTranslations('dashboard.workDetail.appDeploy');
    const now = useClientNow();

    const deployed = status.state !== 'not-deployed';
    const deploying = isAppStatusBusy({ ...status, requests: [] });
    const lastDeploymentFailed = FAILED_DEPLOYMENT_STATES.has(
        status.currentDeployment?.state ?? '',
    );
    const components = deployed ? (status.snapshot?.components ?? []) : [];
    const outOfMemory = components.filter((component) =>
        withinHours(component.oomKilledAt, now, OUT_OF_MEMORY_HOURS),
    );
    const Icon = presentation.icon;

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span
                    data-testid="app-health-state"
                    className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                        presentation.chip,
                    )}
                >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {tDeploy(`status.${presentation.label}`)}
                </span>
                {deployed && status.url && (
                    <a
                        href={status.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="app-health-address"
                        className={cn(EXTERNAL_LINK, 'min-w-0 text-sm font-medium')}
                    >
                        <span className="break-all">{withoutScheme(status.url)}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </a>
                )}
                {deployed && status.sourceOffer && (
                    <a
                        href={status.sourceOffer.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="app-health-source"
                        className={cn(EXTERNAL_LINK, 'text-sm')}
                    >
                        {tDeploy('source')}
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </a>
                )}
            </div>

            {presentation.problem && (
                <p
                    className="text-sm text-text dark:text-text-dark"
                    data-testid="app-health-problem"
                >
                    {t(presentation.problem)}
                </p>
            )}
            {!deployed && !deploying && (
                <p className={SECONDARY_TEXT} data-testid="app-health-not-running">
                    {tDeploy('notRunning')}
                </p>
            )}
            {deploying && <p className={SECONDARY_TEXT}>{t('deploying')}</p>}
            {lastDeploymentFailed && (
                <p
                    className="text-sm text-red-700 dark:text-red-300"
                    data-testid="app-health-deployment-failed"
                >
                    {t('lastDeploymentFailed')}
                </p>
            )}
            {outOfMemory.map((component) => (
                <p
                    key={component.name}
                    className="text-sm text-red-700 dark:text-red-300"
                    data-testid="app-health-out-of-memory"
                >
                    {t('outOfMemory', { name: component.name })}
                </p>
            ))}

            {deployed && (
                <p
                    className="flex flex-wrap gap-x-2 text-xs text-text-secondary dark:text-text-secondary-dark"
                    data-testid="app-health-checked"
                >
                    {components.map((component) => (
                        <span key={component.name} className="tabular-nums">
                            {component.name} {component.ready}/{component.desired}
                        </span>
                    ))}
                    <CheckedText status={status} now={now} />
                </p>
            )}
        </div>
    );
}

function CheckedText({ status, now }: { status: AppStatusView; now: number | null }) {
    const t = useTranslations('dashboard.workDetail.appHealth');
    const tDeploy = useTranslations('dashboard.workDetail.appDeploy');
    const minutes = minutesSince(status.observedAt, now);

    if (status.observedAt === null) return <span>{t('notChecked')}</span>;
    if (minutes === null) return null;
    if (minutes < STALE_MINUTES) return <span>{t('checkedRecently')}</span>;
    return <span>{tDeploy('stale', { minutes })}</span>;
}

/** A state this build of the web does not know reads as "not deployed", as on the Deploy tab. */
function presentationOf(state: AppRuntimeState): StatePresentation {
    return PRESENTATION[state] ?? PRESENTATION['not-deployed'];
}

/** The leaf under `appDeploy.status` that names a state. */
export function appRuntimeStateLabel(state: AppRuntimeState): StatePresentation['label'] {
    return presentationOf(state).label;
}

function withoutScheme(url: string): string {
    return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
