'use client';

import type { ReactNode } from 'react';
import { Lightbulb, MessageCircleQuestion, Radio } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { RunLedgerRow } from '@ever-works/contracts';
import { STATUS_STYLES } from '@/components/ideas/idea-status';
import { RunOutcomeBadge } from '@/components/runs/RunOutcomeBadge';
import { buildRunsSearch, formatRunDuration } from '@/components/runs/runs.shared';
import { Button } from '@/components/ui/button';
import { useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { useDurationUnitText } from '@/lib/hooks/use-duration-unit-text';
import { cn } from '@/lib/utils/cn';
import { liveRunElapsedMs, liveRunSince, type MissionLiveRuns } from './mission-live-runs';
import { useMissionLiveRuns } from './use-mission-live-runs';

const sectionCard =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5';

const mutedText = 'text-xs text-text-muted dark:text-text-muted-dark';

function missionRunsHref(missionId: string): string {
    const search = buildRunsSearch({
        granularity: 'month',
        date: null,
        filters: { missionId },
        runId: null,
    });
    return `${ROUTES.DASHBOARD_AGENTS_ACTIVITY}?view=ledger&${search}`;
}

/**
 * **Live runs**: what is going on for this Mission right now, from `GET /runs/open` (the runs of
 * its Tasks) and its Ideas that are queued or being built. A colleague who can open the Mission
 * sees their own runs only, and the box says so.
 */
export function MissionLiveRunsPanel({
    missionId,
    isOwner,
    version = 0,
}: {
    missionId: string;
    isOwner: boolean;
    /** Changes when the page did something that may start a run; the box then reads again. */
    version?: number;
}) {
    const t = useTranslations('dashboard.missionDetail');
    const { answer, hasFailed, readAgain } = useMissionLiveRuns(missionId, version);
    const live = answer?.live;
    const isFirstRead = !live && !hasFailed;
    const isEmpty = live !== undefined && live.runs.length === 0 && live.ideas.length === 0;
    const hasRows = live !== undefined && !isEmpty;

    return (
        <section className={sectionCard} data-testid="mission-live-runs">
            <div className="flex items-center gap-2.5 mb-4">
                <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 border bg-surface-secondary dark:bg-surface-secondary-dark border-border/60 dark:border-border-dark/60">
                    <Radio className="w-3.5 h-3.5 text-text-secondary dark:text-text-secondary-dark" />
                </div>
                <h2 className="text-sm font-semibold text-text dark:text-text-dark">
                    {t('sections.liveRuns')}
                </h2>
            </div>
            {isFirstRead && <p className={mutedText}>{t('liveRuns.loading')}</p>}
            {isEmpty && (
                <p className={mutedText} data-testid="mission-live-runs-empty">
                    {t('liveRuns.empty')}
                </p>
            )}
            {hasRows && <LiveRows live={live} readAt={answer?.readAt ?? 0} missionId={missionId} />}
            {!isOwner && live && <p className={cn(mutedText, 'mt-2')}>{t('liveRuns.ownOnly')}</p>}
            {hasFailed && (
                <div className="mt-3 flex flex-wrap items-center gap-3" role="alert">
                    <p className="text-xs text-danger">{t('liveRuns.unavailable')}</p>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void readAgain()}
                    >
                        {t('liveRuns.tryAgain')}
                    </Button>
                </div>
            )}
        </section>
    );
}

function LiveRows({
    live,
    readAt,
    missionId,
}: {
    live: MissionLiveRuns;
    readAt: number;
    missionId: string;
}) {
    const t = useTranslations('dashboard.missionDetail');
    const tIdea = useTranslations('dashboard.ideasPage');
    const hiddenRuns = live.runTotal - live.runs.length;

    return (
        <>
            <ul className="-mx-2 space-y-1">
                {live.runs.map((run) => (
                    <LiveRunRow key={run.id} run={run} readAt={readAt} />
                ))}
                {live.ideas.map((idea) => (
                    <LiveRow
                        key={idea.id}
                        href={ROUTES.DASHBOARD_IDEA(idea.id)}
                        title={idea.title}
                        detail={t('liveRuns.idea')}
                        icon={<Lightbulb className="h-3 w-3 shrink-0" aria-hidden />}
                        badge={
                            <span
                                className={cn(
                                    'inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset',
                                    STATUS_STYLES[idea.status].badge,
                                )}
                            >
                                {tIdea(`filters.${idea.status}`)}
                            </span>
                        }
                    />
                ))}
            </ul>
            {hiddenRuns > 0 && (
                <Link
                    href={missionRunsHref(missionId)}
                    className="mt-2 inline-block text-xs text-primary hover:underline"
                    data-testid="mission-live-runs-more"
                >
                    {t('liveRuns.more', { count: hiddenRuns })}
                </Link>
            )}
            {live.hasMoreIdeas && (
                <p className={cn(mutedText, 'mt-2')}>
                    {t('liveRuns.moreIdeas', { section: t('sections.ideas') })}
                </p>
            )}
        </>
    );
}

function LiveRunRow({ run, readAt }: { run: RunLedgerRow; readAt: number }) {
    const t = useTranslations('dashboard.missionDetail');
    const unitText = useDurationUnitText();
    const dateTimeText = useDateTimeText();
    const relativeTimeText = useRelativeTimeText();
    const since = liveRunSince(run);
    const agentName = run.agentName ?? run.agentId;

    // A question can stay open for weeks, which reads better as a date than as hours.
    let howLong = formatRunDuration(liveRunElapsedMs(run, readAt), unitText);
    let badge = <RunOutcomeBadge status={run.status} />;
    if (run.awaitingInput) {
        howLong = relativeTimeText(since, readAt);
        badge = (
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-300">
                <MessageCircleQuestion className="h-3 w-3 shrink-0" aria-hidden />
                {t('liveRuns.needsAnswer')}
            </span>
        );
    }

    return (
        <LiveRow
            href={ROUTES.DASHBOARD_AGENT_SESSION(run.id)}
            title={run.taskTitle ?? agentName}
            detail={agentName}
            activity={run.currentActivity}
            badge={badge}
            time={
                <time dateTime={since} title={dateTimeText(since)} suppressHydrationWarning>
                    {howLong}
                </time>
            }
        />
    );
}

function LiveRow({
    href,
    title,
    detail,
    activity,
    icon,
    badge,
    time,
}: {
    href: string;
    title: string;
    detail: string;
    activity?: string | null;
    icon?: ReactNode;
    badge: ReactNode;
    time?: ReactNode;
}) {
    return (
        <li>
            <Link
                href={href}
                className="block rounded-md px-2 py-1.5 text-xs hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark"
                data-testid="mission-live-run"
            >
                <span dir="auto" className="block wrap-break-word text-text dark:text-text-dark">
                    {title}
                </span>
                <span className={cn(mutedText, 'mt-1 flex flex-wrap items-center gap-x-2 gap-y-1')}>
                    {badge}
                    {time}
                    <span className="inline-flex min-w-0 items-center gap-1">
                        {icon}
                        <span dir="auto" className="min-w-0 wrap-break-word">
                            {detail}
                        </span>
                    </span>
                </span>
                {activity && (
                    <span
                        dir="auto"
                        className="mt-1 line-clamp-2 wrap-break-word text-text-secondary dark:text-text-secondary-dark"
                    >
                        {activity}
                    </span>
                )}
            </Link>
        </li>
    );
}
