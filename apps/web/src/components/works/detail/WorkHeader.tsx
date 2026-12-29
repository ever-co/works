'use client';

import { Work } from '@/lib/api/types-only';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';
import { getGenerationStatusConfig } from '@/lib/utils/generation-status';
import { useTranslations } from 'next-intl';
import { WorkMemberRole, WorkScheduleStatus } from '@/lib/api/enums';
import { Link as IconLink, Users, Cog, Github, Clock, AlertTriangle, Pause } from 'lucide-react';
import { useWorkDetail, useWorkPermissions } from './WorkDetailContext';
import { buildPublicComparisonUrl } from '@/lib/utils/comparison';
import { getComparisonSlug } from '@/lib/utils/work-route';
import { withoutWorkspacePrefix } from '@/lib/workspace-scope';
import { Link, usePathname } from '@/i18n/navigation';
import { ShinyText } from '@/components/ui/ShinyText';
import { AnimatedClock } from '@/components/ui/AnimatedClock';
import { WorkAgentsDropdown } from './WorkAgentsDropdown';
import { WorkPauseControl } from './WorkPauseControl';
import { WorkHeaderMenu } from './WorkHeaderMenu';
import { WorkKindBadge } from '../shared/WorkKindBadge';
import { AppSourceRelation } from '../app/AppSourceRelation';
import type { AppSourceRelationSummary } from '@/lib/works/app-source-relation';
import type { Agent } from '@/lib/api/agents';
import { workKindHasRepository } from '@ever-works/contracts';
import { safeWebUrl } from '@/lib/utils/safe-link';
import { workAccount } from '@/lib/works/work-account.shared';
import { workSiteAddress } from '@/lib/works/work-site';
import { CollapsibleMarkdown } from '@/components/markdown/CollapsibleMarkdown';

interface WorkHeaderProps {
    work: Work;
    /** Agents on this Work (pinned by scope + assigned via targets). */
    agents?: Agent[];
    /** Total Agents on this Work upstream — may exceed agents.length. */
    agentsTotal?: number;
    /** Which of `agents` are ASSIGNED (detachable) rather than pinned. */
    assignedAgentIds?: string[];
    /** APW-01 T24 — an App Work's relation to its repository (spec §6.4). */
    appSource?: AppSourceRelationSummary | null;
}

export function WorkHeader({
    work,
    agents = [],
    agentsTotal,
    assignedAgentIds = [],
    appSource = null,
}: WorkHeaderProps) {
    const t = useTranslations('dashboard.workDetail');
    const account = workAccount(work);
    const dateTimeText = useDateTimeText();
    const { repoLinks } = useWorkDetail();
    const { role, canEdit } = useWorkPermissions();
    // Work pause — set while nothing new starts for this Work.
    const isPaused = Boolean(work.pausedAt);
    const pathname = usePathname();

    const isShared = role && role !== WorkMemberRole.OWNER;

    const hasWarnings = !!work.generateStatus?.warnings?.length;
    const statusStyle = getGenerationStatusConfig(work.generateStatus?.status, {
        hasWarnings,
    });
    const isScheduled = work.scheduledStatus === WorkScheduleStatus.ACTIVE;
    const isGenerating = statusStyle.labelKey === 'generating';
    // A Project is never generated, so "not started" would stand beside its name for ever.
    const hasRepository = workKindHasRepository(work.kind);
    const showStatusBadge = hasRepository && (!isScheduled || isGenerating);
    const showScheduledBadge = isScheduled && !isGenerating;
    const statusLabel =
        statusStyle.labelKey === 'generatedWithWarnings'
            ? t('status.generated')
            : t(`status.${statusStyle.labelKey}`);
    const comparisonSlug = getComparisonSlug(withoutWorkspacePrefix(pathname));
    const siteAddress = workSiteAddress(work);
    // C-12: `work.website` is what a deployment plugin reported, so it is linked
    // only as an http(s) URL — on the comparison route and off it.
    const externalWebsiteUrl = safeWebUrl(
        siteAddress && comparisonSlug
            ? buildPublicComparisonUrl(siteAddress, comparisonSlug)
            : siteAddress,
    );

    return (
        <div className="relative mb-6">
            <div className="relative">
                {/* On a phone the buttons go below the name, from `sm` on beside it. */}
                <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                    {/* Title + inline status badges */}
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
                        <h1 className="min-w-0 wrap-break-word text-xl font-bold leading-tight text-text dark:text-text-dark sm:text-2xl">
                            {work.name}
                        </h1>

                        {showStatusBadge && (
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-normal whitespace-nowrap shrink-0',
                                    statusStyle.badge,
                                    isGenerating && 'animate-pulse',
                                )}
                            >
                                {isGenerating ? <ShinyText text={statusLabel} /> : statusLabel}
                                {statusStyle.labelKey === 'generatedWithWarnings' && (
                                    <AlertTriangle className="w-3 h-3" />
                                )}
                            </span>
                        )}

                        {showScheduledBadge && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-normal shrink-0 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                                {hasWarnings && <AlertTriangle className="w-3 h-3" />}
                                {statusLabel}
                                <AnimatedClock className="w-3 h-3" />
                            </span>
                        )}

                        {isPaused && (
                            <span
                                className="inline-flex items-center gap-1 rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-normal shrink-0 text-text-secondary dark:bg-white/8 dark:text-text-secondary-dark"
                                title={work.pauseReason || t('pause.badgeTooltip')}
                                data-testid="work-paused-badge"
                            >
                                <Pause className="w-3 h-3" />
                                {t('pause.badge')}
                            </span>
                        )}

                        {isShared && (
                            <span
                                className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-normal shrink-0 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300"
                                title={t('shared.tooltip', { role: t(`role.${role}`) })}
                            >
                                <Users className="w-3 h-3" />
                                {t(`role.${role}`)}
                            </span>
                        )}

                        {isShared && <WorkHeaderMenu workId={work.id} workName={work.name} />}
                    </div>

                    <div
                        className="mt-3 flex flex-wrap items-center gap-2 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:mt-0 sm:flex-nowrap"
                        data-testid="work-header-actions"
                    >
                        {/* Work pause — editors and above, the bar the API enforces. */}
                        {canEdit && (
                            <WorkPauseControl
                                workId={work.id}
                                workName={work.name}
                                paused={isPaused}
                            />
                        )}

                        {/* Agents on this Work — list + the two on-ramps in
                            the dropdown footer: assign an existing Agent, or
                            create a new one (the FU-3 flow). */}
                        <WorkAgentsDropdown
                            workId={work.id}
                            agents={agents}
                            total={agentsTotal}
                            assignedAgentIds={assignedAgentIds}
                        />

                        {/* External link */}
                        {externalWebsiteUrl && (
                            <Link
                                href={externalWebsiteUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-lg border border-border dark:border-border-dark p-2 text-text-secondary dark:text-text-secondary-dark hover:border-primary/40 hover:text-primary dark:hover:text-primary transition-colors"
                            >
                                <IconLink className="w-4 h-4" />
                            </Link>
                        )}
                    </div>

                    <div className="min-w-0 sm:col-start-1">
                        {/* Description */}
                        {work.description && (
                            <CollapsibleMarkdown
                                content={work.description}
                                collapsedHeight={120}
                                className="mt-1.5"
                                data-testid="work-description"
                            />
                        )}

                        {/* Meta row */}
                        <div className="mt-4 flex flex-wrap items-center gap-3">
                            {/* Work type — leads the row so the kind is the
                                first thing read under the title. */}
                            <WorkKindBadge kind={work.kind} variant="inline" />
                            {/* APW-01 T24 — right after the App chip (spec §6.4). */}
                            {appSource && <AppSourceRelation summary={appSource} />}

                            {/* Slug */}
                            <div className="flex min-w-0 items-center gap-1 text-[11px] text-text-secondary dark:text-text-secondary-dark">
                                <Cog className="w-3.5 h-3.5 shrink-0 opacity-60" />
                                <code className="min-w-0 wrap-break-word rounded bg-black/5 px-1.5 py-0.5 font-mono dark:bg-white/8">
                                    {work.slug}
                                </code>
                            </div>

                            {work.organization && account && (
                                <div className="flex items-center gap-1 text-[11px] text-text-secondary dark:text-text-secondary-dark">
                                    <Users className="w-3.5 h-3.5 opacity-60" />
                                    <span>{account}</span>
                                </div>
                            )}

                            {(() => {
                                if (!hasRepository) return null;
                                const inner = (
                                    <>
                                        <Github className="w-3.5 h-3.5 opacity-60" />
                                        <span className="capitalize">{work.gitProvider}</span>
                                    </>
                                );
                                if (repoLinks?.main) {
                                    return (
                                        <a
                                            href={repoLinks.main}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex items-center gap-1 text-[11px] text-text-secondary dark:text-text-secondary-dark hover:text-text dark:hover:text-text-dark transition-colors"
                                        >
                                            {inner}
                                        </a>
                                    );
                                }
                                return (
                                    <div className="flex items-center gap-1 text-[11px] text-text-secondary dark:text-text-secondary-dark">
                                        {inner}
                                    </div>
                                );
                            })()}

                            <div className="flex items-center gap-1 text-[11px] text-text-secondary dark:text-text-secondary-dark">
                                <Clock className="w-3.5 h-3.5 opacity-60" />
                                <span>{dateTimeText(work.createdAt, SHORT_DATE)}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
