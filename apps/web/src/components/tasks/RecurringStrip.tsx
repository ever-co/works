'use client';

import { useId, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, ChevronDown, Repeat } from 'lucide-react';
import { ScheduleCountdown } from '@/components/schedules/ScheduleCountdown';
import { useCadenceText } from '@/components/schedules/use-cadence-text';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import type { TaskBoardRecurring, TaskBoardRecurringTask } from '@/lib/api/tasks';
import { ROUTES } from '@/lib/constants';
import {
    isTasksBoardSwitchOn,
    setTasksBoardSwitch,
    TASKS_BOARD_RECURRING_PARAM,
    TASKS_BOARD_SWITCH_ON,
} from '@/lib/tasks-view';
import { cn } from '@/lib/utils/cn';

const NEXT_RUN: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
};

const RECURRING_SCHEDULES = `${ROUTES.DASHBOARD_ACTIVITY_SCHEDULES}&source=recurring_task`;

const STRIP_FRAME =
    'rounded-lg border border-border bg-card dark:border-border-dark dark:bg-card-primary-dark';

const STRIP_LINE = 'flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-xs';

const STRIP_BUTTON =
    'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-text-secondary hover:bg-surface-secondary dark:text-text-secondary-dark dark:hover:bg-surface-secondary-dark';

/** Folding needs nothing from the server, so only the address changes; the cards stay. */
function rememberFold(isOpen: boolean): void {
    const url = new URL(window.location.href);
    setTasksBoardSwitch(url.searchParams, TASKS_BOARD_RECURRING_PARAM, isOpen);
    window.history.replaceState(null, '', url);
}

function useIsUnfolded(): boolean {
    const searchParams = useSearchParams();
    return isTasksBoardSwitchOn(searchParams?.get(TASKS_BOARD_RECURRING_PARAM));
}

/**
 * The recurring Tasks above the columns of the Task board: how many there are and when the next
 * one runs, and unfolded each of them with its rhythm. They make Tasks, so they are no cards
 * themselves unless `asCards` puts them back into the columns.
 */
export function RecurringStrip({
    recurring,
    asCards,
    onAsCardsChange,
}: {
    recurring: TaskBoardRecurring;
    asCards: boolean;
    onAsCardsChange: (asCards: boolean) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.recurringStrip');
    const listId = useId();
    const isOpen = useIsUnfolded();
    if (recurring.total === 0) return null;

    const nextRun = recurring.tasks.find((task) => task.state === 'active')?.nextOccurrenceAt;
    const unnamed = recurring.total - recurring.tasks.length;

    return (
        <section aria-label={t('title')} data-testid="task-recurring-strip" className={STRIP_FRAME}>
            <div className={STRIP_LINE}>
                <Repeat className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                <span className="font-medium text-text dark:text-text-dark">
                    {t('count', { count: recurring.total })}
                </span>
                {nextRun && (
                    <span className="text-text-muted dark:text-text-muted-dark">
                        {t.rich('next', { when: () => <ScheduleCountdown target={nextRun} /> })}
                    </span>
                )}
                <button
                    type="button"
                    onClick={() => rememberFold(!isOpen)}
                    aria-expanded={isOpen}
                    aria-controls={listId}
                    className={cn(STRIP_BUTTON, 'ms-auto')}
                >
                    {isOpen && t('hide')}
                    {!isOpen && t('show')}
                    <ChevronDown
                        className={cn('h-3.5 w-3.5 transition-transform', isOpen && 'rotate-180')}
                        aria-hidden="true"
                    />
                </button>
            </div>
            <div
                id={listId}
                hidden={!isOpen}
                className="border-t border-border px-3 py-2 dark:border-border-dark"
            >
                <ul className="divide-y divide-border/60 sm:max-h-60 sm:overflow-y-auto dark:divide-border-dark/60">
                    {recurring.tasks.map((task) => (
                        <RecurringRow key={task.id} task={task} />
                    ))}
                </ul>
                {unnamed > 0 && <StripNote>{t('more', { count: unnamed })}</StripNote>}
                <StripNote>{t('lead')}</StripNote>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => onAsCardsChange(!asCards)}
                        data-testid="task-recurring-as-cards"
                        className={STRIP_BUTTON}
                    >
                        {asCards && t('asCardsOff')}
                        {!asCards && t('asCards')}
                    </button>
                    <Link href={RECURRING_SCHEDULES} className={STRIP_BUTTON}>
                        {t('schedules')}
                    </Link>
                </div>
            </div>
        </section>
    );
}

/** The recurring Tasks could not be read. They have no cards, so the board has to say it. */
export function RecurringStripError() {
    const t = useTranslations('dashboard.tasksPage.recurringStrip');
    return (
        <div
            role="alert"
            data-testid="task-recurring-strip-error"
            className={cn(STRIP_FRAME, STRIP_LINE)}
        >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span className="text-text-secondary dark:text-text-secondary-dark">{t('failed')}</span>
            <Link href={RECURRING_SCHEDULES} className={cn(STRIP_BUTTON, 'ms-auto')}>
                {t('schedules')}
            </Link>
        </div>
    );
}

function StripNote({ children }: { children: ReactNode }) {
    return <p className="mt-2 text-[11px] text-text-muted dark:text-text-muted-dark">{children}</p>;
}

function RecurringRow({ task }: { task: TaskBoardRecurringTask }) {
    const cadenceText = useCadenceText();
    const rhythm = cadenceText({
        sourceType: 'recurring_task',
        cadenceRaw: task.cadenceRaw,
        cadenceHuman: task.cadenceHuman,
    });

    return (
        <li
            data-testid="task-recurring-row"
            data-state={task.state}
            className="grid grid-cols-1 gap-x-4 gap-y-0.5 py-1.5 text-xs @lg/main:grid-cols-[2fr_1.5fr_1fr]"
        >
            <Link
                href={ROUTES.DASHBOARD_TASK(task.id)}
                dir="auto"
                className="truncate font-medium text-text hover:text-primary dark:text-text-dark"
            >
                {task.title}
            </Link>
            <span className="text-text-secondary dark:text-text-secondary-dark">
                {rhythm}{' '}
                <bdi dir="ltr" className="text-[10px] text-text-muted dark:text-text-muted-dark">
                    {task.timezone}
                </bdi>
            </span>
            <RecurringWhen task={task} />
        </li>
    );
}

/** When it runs next, or why it will not. */
function RecurringWhen({ task }: { task: TaskBoardRecurringTask }) {
    const t = useTranslations('dashboard.tasksPage.recurringStrip');
    const dateTimeText = useDateTimeText();

    let text = t('ended');
    if (task.state === 'paused') {
        text = t('paused');
    } else if (task.nextOccurrenceAt) {
        text = t('nextAt', { date: dateTimeText(task.nextOccurrenceAt, NEXT_RUN) });
    } else if (task.lastOccurrenceAt) {
        text = t('endedAt', { date: dateTimeText(task.lastOccurrenceAt, SHORT_DATE) });
    }
    return <span className="text-text-muted dark:text-text-muted-dark">{text}</span>;
}

/** Carries the unfolded strip through the filter form, which reads the page again. */
export function RecurringStripField() {
    const isOpen = useIsUnfolded();
    if (!isOpen) return null;
    return <input type="hidden" name={TASKS_BOARD_RECURRING_PARAM} value={TASKS_BOARD_SWITCH_ON} />;
}
