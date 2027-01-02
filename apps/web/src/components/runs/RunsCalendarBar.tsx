'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight, Keyboard } from 'lucide-react';
import {
    RUN_LEDGER_GRANULARITIES,
    RUN_LEDGER_WINDOW_DAYS,
    type RunLedgerGranularity,
    type RunLedgerWindow,
    type RunLedgerWindowDays,
} from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';

/**
 * Runs ledger (AW-09) — the calendar controls: Day / Week / Month or the last
 * 7 / 30 / 90 days, step back and forward, jump to today, the window's own label, and the timezone every
 * timestamp on the page is shown in. Controls stay live while a window is
 * loading, so a slow window never traps the viewer.
 */
export function RunsCalendarBar({
    window,
    granularity,
    windowDays,
    onGranularityChange,
    onWindowDaysChange,
    onStep,
    onToday,
    onShowShortcuts,
}: {
    window: RunLedgerWindow;
    granularity: RunLedgerGranularity;
    /** Set while the view shows the last days instead of a day, week or month. */
    windowDays?: RunLedgerWindowDays;
    onGranularityChange: (next: RunLedgerGranularity) => void;
    onWindowDaysChange: (next: RunLedgerWindowDays) => void;
    onStep: (direction: -1 | 1) => void;
    onToday: () => void;
    onShowShortcuts: () => void;
}) {
    const t = useTranslations('dashboard.runsPage');
    const locale = useLocale();
    const showsLastDays = windowDays !== undefined;

    return (
        <div className="space-y-2" data-testid="runs-calendar-bar">
            <div className="flex flex-wrap items-center gap-3">
                <div
                    role="group"
                    aria-label={t('granularityLabel')}
                    className="inline-flex rounded-md border border-border dark:border-border-dark overflow-hidden"
                >
                    {RUN_LEDGER_GRANULARITIES.map((option) => (
                        <WindowOption
                            key={option}
                            isChosen={!showsLastDays && granularity === option}
                            onClick={() => onGranularityChange(option)}
                            testId={`runs-granularity-${option}`}
                        >
                            {t(`granularity.${option}`)}
                        </WindowOption>
                    ))}
                </div>
                <div
                    role="group"
                    aria-label={t('lastDaysLabel')}
                    className="inline-flex max-w-full flex-wrap rounded-md border border-border dark:border-border-dark overflow-hidden"
                >
                    {RUN_LEDGER_WINDOW_DAYS.map((days) => (
                        <WindowOption
                            key={days}
                            isChosen={windowDays === days}
                            onClick={() => onWindowDaysChange(days)}
                            testId={`runs-last-days-${days}`}
                        >
                            {t('lastDays', { days })}
                        </WindowOption>
                    ))}
                </div>

                <div className="inline-flex items-center gap-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onStep(-1)}
                        disabled={showsLastDays}
                        aria-label={t('previousWindow')}
                        data-testid="runs-previous-window"
                    >
                        <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden />
                    </Button>
                    <h2
                        className="min-w-48 text-center text-sm font-medium text-text dark:text-text-dark"
                        aria-live="polite"
                        data-testid="runs-window-label"
                    >
                        {formatWindowLabel(window, locale)}
                    </h2>
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onStep(1)}
                        disabled={showsLastDays}
                        aria-label={t('nextWindow')}
                        data-testid="runs-next-window"
                    >
                        <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden />
                    </Button>
                </div>

                <Button variant="secondary" size="sm" onClick={onToday} data-testid="runs-today">
                    {t('today')}
                </Button>

                <span className="flex-1" />
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onShowShortcuts}
                    aria-label={t('shortcuts.button')}
                    data-testid="runs-shortcuts-button"
                >
                    <Keyboard className="w-4 h-4" aria-hidden />
                </Button>
            </div>
            <p className="text-[11px] text-text-muted" data-testid="runs-timezone">
                {t('timezoneNote', { timezone: window.timezone })}
            </p>
            {window.clamped && (
                <p
                    className="text-[11px] text-amber-700 dark:text-amber-300"
                    role="status"
                    data-testid="runs-clamped-notice"
                >
                    {t('clampedNotice')}
                </p>
            )}
        </div>
    );
}

function WindowOption({
    isChosen,
    onClick,
    testId,
    children,
}: {
    isChosen: boolean;
    onClick: () => void;
    testId: string;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            aria-pressed={isChosen}
            onClick={onClick}
            className={cn(
                'px-3 h-8 text-xs transition-colors',
                isChosen
                    ? 'bg-primary text-white'
                    : 'text-text-secondary dark:text-text-secondary-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark',
            )}
            data-testid={testId}
        >
            {children}
        </button>
    );
}

const DAY_MS = 86_400_000;

/** The server writes thin spaces around the dash and a browser may write normal ones. */
const THIN_SPACES = /\u2009/g;

function dayRangeLabel(first: Date, last: Date, locale: string): string {
    const range = new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    }).formatRange(first, last);
    return range.replace(THIN_SPACES, ' ');
}

/**
 * "Monday, 8 September 2026" / "7 – 13 September 2026" / "September 2026",
 * formatted from the calendar dates so the label never shifts with the
 * viewer's machine timezone.
 */
export function formatWindowLabel(
    window: Pick<RunLedgerWindow, 'granularity' | 'anchorDate' | 'windowDays'>,
    locale: string,
): string {
    const anchor = new Date(`${window.anchorDate}T12:00:00.000Z`);
    if (window.windowDays) {
        const first = new Date(anchor.getTime() - (window.windowDays - 1) * DAY_MS);
        return dayRangeLabel(first, anchor, locale);
    }
    if (window.granularity === 'month') {
        return new Intl.DateTimeFormat(locale, {
            timeZone: 'UTC',
            month: 'long',
            year: 'numeric',
        }).format(anchor);
    }
    if (window.granularity === 'week') {
        const weekday = (anchor.getUTCDay() + 6) % 7;
        const start = new Date(anchor.getTime() - weekday * DAY_MS);
        const end = new Date(start.getTime() + 6 * DAY_MS);
        return dayRangeLabel(start, end, locale);
    }
    return new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    }).format(anchor);
}
