'use client';

import { useState } from 'react';
import type { RunCalendarDay } from '@ever-works/contracts';
import { useFormatter, useTranslations } from 'next-intl';
import { sumRunDays } from '@/lib/agent-run-days';
import { cn } from '@/lib/utils/cn';

interface Props {
    /** One entry per day, oldest first, also for the days nothing ran on. */
    days: RunCalendarDay[];
    isIncomplete?: boolean;
}

const mutedText = 'text-xs text-text-muted dark:text-text-muted-dark';

/** Runs per day. Failed runs sit on top of the bar, in their own color and with their own word. */
export function AgentRunsChart({ days, isIncomplete = false }: Props) {
    const t = useTranslations('dashboard.agentsPage.work');
    const total = sumRunDays(days);
    if (total.runs === 0) {
        return (
            <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('runsEmpty')}</p>
        );
    }
    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <p className={mutedText}>{t('runsOfDay', total)}</p>
                <Legend />
            </div>
            <Bars days={days} label={t('runsOfDay', total)} />
            {isIncomplete ? <p className={mutedText}>{t('runsIncomplete')}</p> : null}
            <RunDaysTable days={days} />
        </div>
    );
}

function Legend() {
    const t = useTranslations('dashboard.agentsPage.work');
    return (
        <ul className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', mutedText)}>
            <li className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-2 rounded-sm bg-info forced-color-adjust-none" />
                {t('runsOther')}
            </li>
            <li className="flex items-center gap-1.5">
                <span
                    aria-hidden
                    className="h-2 w-2 rounded-sm bg-danger forced-color-adjust-none"
                />
                {t('runsFailedWord')}
            </li>
        </ul>
    );
}

function useDayText(): (date: string) => string {
    const format = useFormatter();
    // The date is a calendar date already, so no time zone may move it.
    return (date) =>
        format.dateTime(new Date(`${date}T00:00:00Z`), {
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
        });
}

function Bars({ days, label }: { days: RunCalendarDay[]; label: string }) {
    const dayText = useDayText();
    const [pointedAt, setPointedAt] = useState<number | null>(null);
    const highest = Math.max(...days.map((day) => day.runs));
    const middle = Math.floor((days.length - 1) / 2);
    return (
        <div className="flex gap-2">
            <div
                aria-hidden
                className={cn('flex h-32 flex-col justify-between tabular-nums', mutedText)}
            >
                <span className="-translate-y-1/2">{highest}</span>
                <span className="translate-y-1/2">0</span>
            </div>
            <div className="relative min-w-0 flex-1">
                {pointedAt === null ? null : (
                    <DayTooltip day={days[pointedAt]} index={pointedAt} count={days.length} />
                )}
                <div
                    role="img"
                    aria-label={label}
                    onPointerLeave={() => setPointedAt(null)}
                    className="flex h-32 items-stretch border-y border-border/60 border-t-border/30 dark:border-border-dark/60 dark:border-t-border-dark/30"
                >
                    {days.map((day, index) => (
                        <div
                            key={day.date}
                            data-testid="agent-runs-bar"
                            onPointerEnter={() => setPointedAt(index)}
                            onPointerDown={() => setPointedAt(index)}
                            className={cn(
                                'flex min-w-0 flex-1 flex-col items-center justify-end gap-0.5 px-px',
                                pointedAt === index &&
                                    'bg-surface-secondary dark:bg-surface-secondary-dark',
                            )}
                        >
                            <Segment
                                count={day.failures}
                                highest={highest}
                                className="rounded-t bg-danger"
                            />
                            <Segment
                                count={day.runs - day.failures}
                                highest={highest}
                                className={cn('bg-info', day.failures === 0 && 'rounded-t')}
                            />
                        </div>
                    ))}
                </div>
                <div aria-hidden className={cn('mt-1.5 flex justify-between gap-2', mutedText)}>
                    <span>{dayText(days[0].date)}</span>
                    <span>{dayText(days[middle].date)}</span>
                    <span>{dayText(days[days.length - 1].date)}</span>
                </div>
            </div>
        </div>
    );
}

function Segment({
    count,
    highest,
    className,
}: {
    count: number;
    highest: number;
    className: string;
}) {
    if (count === 0) return null;
    const share = (count / highest) * 100;
    return (
        <div
            style={{ height: `${share}%` }}
            className={cn('min-h-[3px] w-full max-w-3.5 forced-color-adjust-none', className)}
        />
    );
}

function DayTooltip({ day, index, count }: { day: RunCalendarDay; index: number; count: number }) {
    const t = useTranslations('dashboard.agentsPage.work');
    const dayText = useDayText();
    const isInFirstHalf = index < count / 2;
    // Anchored on the near side, so it never runs out of the card on a phone.
    const position = isInFirstHalf
        ? { insetInlineStart: `${(index / count) * 100}%` }
        : { insetInlineEnd: `${((count - 1 - index) / count) * 100}%` };
    return (
        <div
            aria-hidden
            style={position}
            className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-xs text-text shadow-md dark:border-border-dark dark:bg-surface-dark dark:text-text-dark"
        >
            <span className="font-medium">{dayText(day.date)}</span>
            <span className="ms-2 text-text-secondary dark:text-text-secondary-dark">
                {t('runsOfDay', { runs: day.runs, failures: day.failures })}
            </span>
        </div>
    );
}

function RunDaysTable({ days }: { days: RunCalendarDay[] }) {
    const t = useTranslations('dashboard.agentsPage.work');
    const dayText = useDayText();
    return (
        <details className={mutedText}>
            <summary className="w-fit cursor-pointer rounded hover:text-text focus-visible:outline-2 focus-visible:outline-primary dark:hover:text-text-dark">
                {t('runsTable')}
            </summary>
            <div className="mt-2 max-h-56 overflow-y-auto">
                <table className="w-full text-start tabular-nums">
                    <thead>
                        <tr>
                            <th scope="col" className="py-1 text-start font-medium">
                                {t('runsDay')}
                            </th>
                            <th scope="col" className="py-1 text-end font-medium">
                                {t('runsCount')}
                            </th>
                            <th scope="col" className="py-1 text-end font-medium">
                                {t('runsFailedWord')}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {[...days].reverse().map((day) => (
                            <tr
                                key={day.date}
                                className="border-t border-border/40 dark:border-border-dark/40"
                            >
                                <th scope="row" className="py-1 text-start font-normal">
                                    {dayText(day.date)}
                                </th>
                                <td className="py-1 text-end">{day.runs}</td>
                                <td className="py-1 text-end">{day.failures}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    );
}
