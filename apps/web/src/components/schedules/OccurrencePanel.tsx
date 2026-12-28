'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useRunDurationText } from '@/components/agents/use-run-duration-text';
import { formatCents } from '@/components/runs/runs.shared';
import type { ScheduleOccurrence } from '@/lib/api/schedules';
import { ROUTES } from '@/lib/constants';
import { OccurrenceOutcomeLabel } from './OccurrenceOutcomeLabel';
import { countOutcomes, type CalendarChip } from './schedule-calendar.shared';
import { SOURCE_META } from './SchedulesList';
import { useCadenceText } from './use-cadence-text';
import { useCalendarTimeText } from './use-calendar-time-text';

/** The times of a busy day that went wrong, as many as a small panel can list. */
const MAX_PROBLEMS = 5;

const LINK_STYLE = 'font-medium text-primary hover:underline';
const MUTED = 'text-text-muted dark:text-text-muted-dark';

/** What a chip opens: the schedule, what became of the time, and the links to both. */
export function OccurrencePanel({ chip }: { chip: CalendarChip }) {
    const t = useTranslations('dashboard.schedules');
    const cadenceText = useCadenceText();
    const { schedule, times } = chip;
    const source = t(`sourceTypes.${SOURCE_META[schedule.sourceType].labelKey}`);
    const isSingle = times.length === 1;

    return (
        <div className="space-y-2">
            <div>
                <p className="text-sm font-semibold text-text dark:text-text-dark">
                    <bdi>{schedule.name}</bdi>
                </p>
                <p className={MUTED}>
                    {source}
                    {schedule.agentName && (
                        <>
                            {' · '}
                            <bdi>{schedule.agentName}</bdi>
                        </>
                    )}
                </p>
                <p className={MUTED}>{cadenceText(schedule)}</p>
            </div>
            {isSingle ? <SingleTime time={times[0]} /> : <ManyTimes times={times} />}
            <p>
                <Link href={schedule.link} className={LINK_STYLE}>
                    {t('calendar.openSchedule')}
                </Link>
            </p>
        </div>
    );
}

function SingleTime({ time }: { time: ScheduleOccurrence }) {
    const t = useTranslations('dashboard.schedules.calendar');
    const timeText = useCalendarTimeText();
    return (
        <div className="space-y-1 text-text dark:text-text-dark">
            <p>{t('plannedFor', { when: timeText.dayAndTime(time.expectedAt) })}</p>
            <p className="flex flex-wrap items-center gap-x-1.5">
                <OccurrenceOutcomeLabel outcome={time.outcome} />
                <RunFacts time={time} />
            </p>
            <OutcomeReason time={time} />
            <OutcomeLink time={time} />
        </div>
    );
}

function RunFacts({ time }: { time: ScheduleOccurrence }) {
    const locale = useLocale();
    const durationText = useRunDurationText();
    const duration = time.durationMs === null ? null : durationText.run(time.durationMs);
    const cost = formatCents(time.costCents, locale);
    const facts = [duration, cost].filter(Boolean);
    if (facts.length === 0) return null;
    return <span className={MUTED}>{facts.join(' · ')}</span>;
}

function OutcomeReason({ time }: { time: ScheduleOccurrence }) {
    const t = useTranslations('dashboard.schedules.calendar');
    if (time.reasonKey) return <p className={MUTED}>{t(`reasons.${time.reasonKey}`)}</p>;
    if (time.outcome === 'unknown') return <p className={MUTED}>{t('unknownBody')}</p>;
    return null;
}

function OutcomeLink({ time }: { time: ScheduleOccurrence }) {
    const t = useTranslations('dashboard.schedules.calendar');
    if (time.runId) {
        return (
            <p>
                <Link href={ROUTES.DASHBOARD_AGENT_SESSION(time.runId)} className={LINK_STYLE}>
                    {t('openRun')}
                </Link>
            </p>
        );
    }
    if (time.evidence !== 'sourceRecord' || !time.link) return null;
    return (
        <p>
            <Link href={time.link} className={LINK_STYLE}>
                {t('openRecord')}
            </Link>
        </p>
    );
}

function ManyTimes({ times }: { times: ScheduleOccurrence[] }) {
    const t = useTranslations('dashboard.schedules.calendar');
    const timeText = useCalendarTimeText();
    const problems = times
        .filter((time) => time.outcome === 'failed' || time.outcome === 'did-not-run')
        .slice(0, MAX_PROBLEMS);
    const firstTime = times[0].expectedAt;
    const lastTime = times[times.length - 1].expectedAt;
    return (
        <div className="space-y-2 text-text dark:text-text-dark">
            <p>
                {timeText.day(firstTime)}, {t('times', { count: times.length })}
                <span className={MUTED}>
                    {' · '}
                    {timeText.time(firstTime)} – {timeText.time(lastTime)}
                </span>
            </p>
            <ul className="space-y-0.5">
                {countOutcomes(times).map(({ outcome, count }) => (
                    <li key={outcome} className="flex items-center justify-between gap-2">
                        <OccurrenceOutcomeLabel outcome={outcome} />
                        <span className="tabular-nums">{count}</span>
                    </li>
                ))}
            </ul>
            {problems.map((time) => (
                <div
                    key={time.expectedAt}
                    className="space-y-0.5 border-t border-border pt-2 dark:border-border-dark"
                >
                    <p className="flex items-center gap-1.5">
                        <span className="tabular-nums">{timeText.time(time.expectedAt)}</span>
                        <OccurrenceOutcomeLabel outcome={time.outcome} />
                    </p>
                    <OutcomeReason time={time} />
                    <OutcomeLink time={time} />
                </div>
            ))}
        </div>
    );
}
