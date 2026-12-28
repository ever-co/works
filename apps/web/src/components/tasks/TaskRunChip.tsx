'use client';

import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { formatMoneyCents } from '@/lib/utils/money';
import { compactCount } from '@/lib/utils/number-text';
import type { Task, TaskRun, TaskRunStatus } from '@/lib/api/tasks';

/**
 * Kanban run cockpit (Wave 2) — compact live-run chip for Task kanban
 * cards, rendered next to the branch chip whenever the list embedded a
 * latest run (`includeRun=true`).
 *
 * Status dot: queued = gray pulse, running = blue pulse, completed =
 * green, failed = red (cancelled = static gray), stopped on a question =
 * amber (such a run is stored as completed). `currentActivity` is
 * rendered strictly as a text node — NEVER as markup — and truncated;
 * the token counter is compacted ("12.4k").
 */

const STATUS_DOTS: Record<TaskRunStatus, string> = {
    queued: 'bg-slate-400 animate-pulse',
    running: 'bg-blue-500 animate-pulse',
    completed: 'bg-emerald-500',
    failed: 'bg-red-500',
    cancelled: 'bg-slate-400',
};

const STATUS_TONES: Record<TaskRunStatus, string> = {
    queued: 'bg-slate-100 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300',
    running: 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300',
    completed: 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300',
    failed: 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300',
    cancelled: 'bg-slate-100 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400',
};

const AWAITING_INPUT_DOT = 'bg-amber-500';
const AWAITING_INPUT_TONE = 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300';

const FALLBACK_DOT = 'bg-slate-400';
const FALLBACK_TONE = 'bg-slate-100 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300';

/** The run stopped on a question and nothing runs until it is answered. */
function isAwaitingInput(run: TaskRun): boolean {
    const live = run.status === 'queued' || run.status === 'running';
    return run.awaitingInput === true && !live;
}

interface RunLook {
    dot: string;
    tone: string;
    label: string;
    title: string;
}

type RunChipText = ReturnType<typeof useTranslations<'dashboard.tasksPage.runChip'>>;

function runLook(run: TaskRun, t: RunChipText): RunLook {
    if (isAwaitingInput(run)) {
        return {
            dot: AWAITING_INPUT_DOT,
            tone: AWAITING_INPUT_TONE,
            label: t('awaitingInput'),
            title: t('awaitingInputTitle'),
        };
    }
    const label = STATUS_DOTS[run.status] ? t(run.status) : run.status;
    return {
        dot: STATUS_DOTS[run.status] ?? FALLBACK_DOT,
        tone: STATUS_TONES[run.status] ?? FALLBACK_TONE,
        label,
        title: run.currentActivity ?? label,
    };
}

/** 999 → "999", 12_400 → "12.4k", 3_100_000 → "3.1M". */
export function formatCompactTokens(count: number, locale: string): string {
    if (!Number.isFinite(count) || count < 0) return '0';
    if (locale !== 'en') return compactCount(count, locale);
    if (count < 1000) return String(Math.round(count));
    const compact = (value: number, suffix: string) => {
        const rounded = (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '');
        return `${rounded}${suffix}`;
    };
    if (count < 1_000_000) return compact(count / 1000, 'k');
    return compact(count / 1_000_000, 'M');
}

export function TaskRunChip({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.runChip');
    const locale = useLocale();
    const run = task.run;
    if (!run) return null;

    const look = runLook(run, t);

    return (
        <span
            data-testid="task-run-chip"
            // Plain-text title only — currentActivity must never be markup.
            title={look.title}
            className={cn(
                'inline-flex items-center gap-1.5 max-w-full text-[10px] px-1.5 py-0.5 rounded',
                look.tone,
            )}
        >
            <span
                className={cn('w-1.5 h-1.5 rounded-full shrink-0', look.dot)}
                aria-hidden="true"
            />
            <span className="font-medium uppercase tracking-wide shrink-0">{look.label}</span>
            {run.currentActivity ? (
                <span dir="auto" className="truncate">
                    {run.currentActivity}
                </span>
            ) : null}
            {run.totalTokens != null && (
                <span
                    className="font-mono shrink-0"
                    title={t('tokens', { count: run.totalTokens })}
                >
                    {formatCompactTokens(run.totalTokens, locale)}
                </span>
            )}
            {/* Cost telemetry (Wave 4 M7) - the board chip showed how much
                the run THOUGHT but never how much it COST. Same
                dollars-and-cents rendering as the Sessions list so the two
                cockpits read identically, and no new i18n key: a currency
                amount needs no translated label here. */}
            {run.costCents != null && (
                <span className="font-mono shrink-0" data-testid="task-run-chip-cost">
                    {formatMoneyCents(run.costCents, 'usd', locale)}
                </span>
            )}
        </span>
    );
}
