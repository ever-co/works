'use client';

import { useRouter } from '@/i18n/navigation';
import { useMemo, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Pause, Play, Repeat, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { Select } from '@/components/ui/select';
import type { Task } from '@/lib/api/tasks';
import { clearTaskRecurringAction, setTaskRecurringAction } from '@/app/actions/tasks';
import { MaxOpenInstancesEditor, MaxOpenInstancesField } from './TaskRecurringOverlapControl';
import { RecurrencePausedNote } from './RecurrencePausedNote';
import { useRecurrencePause } from './use-recurrence-pause';
import { parseMaxOpenInstances } from './recurring-overlap';
import { recurrenceEndsAtFor, validZone } from '@/lib/tasks/recurrence-ends-at.shared';
import { AccountRequiredNote } from '@/components/anonymous/AccountRequiredNote';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { usePageTimeZone } from '@/components/time-zone/PageTimeZone';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 17.8 UI.
 *
 * Recurring-task toggle + frequency picker. Sits on the Task
 * detail page beside the transition controls. Two modes:
 *
 *   - Inactive (`task.isRecurring=false`): "Make recurring" CTA
 *     opens a frequency picker (Daily / Weekly / Monthly / Custom
 *     RRULE / Cron) + optional end date / max occurrences.
 *   - Active: shows the current RRULE + nextOccurrenceAt + occurrence
 *     counter, with a "Stop recurring" button that demotes the
 *     template back to a plain Task. The owner can also pause and resume it;
 *     while it is paused the panel says since when and why, and no next date.
 *
 * Both modes carry the overlap limit ("At most N open at a time", blank =
 * no limit): a scheduled fire while that many earlier instances are still
 * open is skipped. On an active template it saves on its own, leaving the
 * cadence alone.
 *
 * The picker emits an RRULE string per RFC 5545 (`FREQ=DAILY` /
 * `FREQ=WEEKLY` / `FREQ=MONTHLY` / custom) or a 5-field cron
 * expression. `TasksService.setRecurring` validates the rule + computes
 * the first `nextOccurrenceAt`; rules with no future occurrences are
 * rejected with a clear error.
 */

/* The right rail is one visual system: every section is the same neutral
 * card with the same uppercase muted heading, and every control is the
 * shared `Select` / `Input` at the rail's `xs` scale. Kept as constants
 * so this section cannot drift away from `TaskBranchSection` and the
 * Details card next to it. */
const SECTION_CLASS =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-3';
const HEADING_CLASS =
    'text-xs font-semibold uppercase tracking-wide text-text-muted flex items-center gap-2';
const FIELD_LABEL_CLASS = 'block text-[10px] uppercase tracking-wide text-text-muted mb-1';
/** Pulls the shared `Input` down to the height/type scale of `Select size="xs"`. */
const FIELD_CLASS = 'h-8 px-2 py-0 text-xs';
/** Keeps the room of the two step buttons. */
const NUMBER_FIELD_CLASS = `${FIELD_CLASS} pe-8 rtl:pr-2`;

type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM' | 'CRON';

/** `HH:MM` from the time input (Daily / Weekly / Monthly need one). */
const TIME_OF_DAY_PATTERN = /^(\d{1,2}):(\d{2})$/;

export function TaskRecurringSection({
    task,
    canEdit = false,
}: {
    task: Task;
    /** Only the owner of the Task may pause and resume its repetition. */
    canEdit?: boolean;
}) {
    if (task.isRecurring) {
        return <ActivePanel task={task} canEdit={canEdit} />;
    }
    return <InactivePanel task={task} />;
}

/** Rail row: fixed label column, value on the right — mirrors `DetailRow`. */
function RecurrenceRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="grid grid-cols-[5.5rem_1fr] items-start gap-3">
            <dt className="text-xs text-text-muted pt-0.5">{label}</dt>
            <dd className="min-w-0">{children}</dd>
        </div>
    );
}

function Field({
    htmlFor,
    label,
    children,
    className,
}: {
    htmlFor: string;
    label: string;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <div className={className}>
            <label htmlFor={htmlFor} className={FIELD_LABEL_CLASS}>
                {label}
            </label>
            {children}
        </div>
    );
}

function ActivePanel({ task, canEdit }: { task: Task; canEdit: boolean }) {
    const t = useTranslations('dashboard.tasksPage.recurring');
    const tActions = useTranslations('dashboard.schedules.actions');
    const dateTimeText = useDateTimeText();
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    // The end is stored as the last moment of a day in the zone of the template.
    const endsAtZone = validZone(task.recurrenceTimezone ?? '') ?? 'UTC';
    const pausing = useRecurrencePause(task.id);
    const isPaused = Boolean(task.recurrencePausedAt);
    const nextOccurrenceAt = isPaused ? null : task.nextOccurrenceAt;
    const canResume = canEdit && isPaused;
    const canPause = canEdit && Boolean(nextOccurrenceAt);

    const handleStop = () => {
        if (!confirm(t('stopConfirm'))) {
            return;
        }
        setError(null);
        startTransition(() => {
            void (async () => {
                try {
                    await clearTaskRecurringAction(task.id);
                    router.refresh();
                } catch (err) {
                    setError(readableErrorMessage(err, t('stopError')));
                }
            })();
        });
    };

    return (
        <section className={SECTION_CLASS} data-testid="task-recurring-section">
            <h2 className={HEADING_CLASS}>
                <Repeat className="w-3.5 h-3.5" />
                {t('section')}
            </h2>
            <dl className="space-y-3">
                {/* Cron and RRULE are stored in separate columns (XOR), so the
                    row names whichever dialect this template actually uses. */}
                <RecurrenceRow label={task.recurrenceCron ? t('cron') : t('rule')}>
                    <bdi
                        dir="ltr"
                        className="text-xs font-mono break-all text-text dark:text-text-dark"
                    >
                        {task.recurrenceCron ?? task.recurrenceRule ?? '—'}
                    </bdi>
                </RecurrenceRow>
                {task.recurrenceTimezone && (
                    <RecurrenceRow label={t('timezone')}>
                        <span className="text-xs font-mono text-text-secondary dark:text-text-secondary-dark">
                            {task.recurrenceTimezone}
                        </span>
                    </RecurrenceRow>
                )}
                {nextOccurrenceAt && (
                    <RecurrenceRow label={t('nextAt')}>
                        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">
                            {dateTimeText(nextOccurrenceAt)}
                        </span>
                    </RecurrenceRow>
                )}
                {task.recurrenceEndsAt && (
                    <RecurrenceRow label={t('ends')}>
                        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">
                            {dateTimeText(task.recurrenceEndsAt, {
                                ...SHORT_DATE,
                                timeZone: endsAtZone,
                            })}
                        </span>
                    </RecurrenceRow>
                )}
                {task.recurrenceMaxOccurrences != null && (
                    <RecurrenceRow label={t('max')}>
                        <span className="text-xs text-text-secondary dark:text-text-secondary-dark">
                            <bdi dir="ltr">
                                {task.recurrenceOccurredCount ?? 0} /{' '}
                                {task.recurrenceMaxOccurrences}
                            </bdi>
                        </span>
                    </RecurrenceRow>
                )}
                {task.recurrenceSkippedAt && (
                    <RecurrenceRow label={t('lastSkipped')}>
                        <span
                            className="text-xs text-text-secondary dark:text-text-secondary-dark"
                            data-testid="task-recurring-last-skipped"
                        >
                            {dateTimeText(task.recurrenceSkippedAt)}
                        </span>
                    </RecurrenceRow>
                )}
            </dl>
            <RecurrencePausedNote task={task} />
            <MaxOpenInstancesEditor task={task} />
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/40 dark:border-border-dark/40">
                {canResume && (
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={pausing.resume}
                        disabled={pausing.pending}
                        className="gap-1.5"
                        data-testid="task-recurring-resume"
                    >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        {tActions('resume')}
                    </Button>
                )}
                {canPause && (
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={pausing.pause}
                        disabled={pausing.pending}
                        className="gap-1.5"
                        data-testid="task-recurring-pause"
                    >
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                        {tActions('pause')}
                    </Button>
                )}
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleStop}
                    disabled={pending}
                    className="text-danger gap-1.5"
                    data-testid="task-recurring-demote"
                >
                    <Trash2 className="w-3.5 h-3.5" />
                    {pending ? '…' : t('demote')}
                </Button>
            </div>
            {pausing.done && (
                <p
                    className="text-xs text-text-secondary dark:text-text-secondary-dark"
                    role="status"
                >
                    {pausing.done}
                </p>
            )}
            {pausing.refused && (
                <p className="text-xs text-danger" role="alert">
                    {pausing.refused}
                </p>
            )}
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}

const DAYS_OF_WEEK = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;

type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

const DAY_MS = 24 * 60 * 60 * 1000;
const A_MONDAY = Date.UTC(2026, 0, 5);

const LAST_DAY_OF_MONTH = 31;
const MAX_OCCURRENCES = 9999;

function atMost(max: number, value: number): number {
    return Math.min(max, Math.max(1, value));
}

/** The short names of the week's days in the page language, Monday first like DAYS_OF_WEEK. */
function weekdayNames(locale: string): string[] {
    const name = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    return DAYS_OF_WEEK.map((_day, index) => name.format(A_MONDAY + index * DAY_MS));
}

function detectBrowserTimezone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
        return 'UTC';
    }
}

function InactivePanel({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.recurring');
    const tNumbers = useTranslations('dashboard.plugins');
    const dayNames = weekdayNames(useLocale());
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [frequency, setFrequency] = useState<Frequency>('WEEKLY');
    const [customRule, setCustomRule] = useState('FREQ=WEEKLY;BYDAY=MO');
    // Schedule-modes upgrade — cron cadence alternative (XOR with the
    // RRULE server-side; this picker only ever sends one of the two).
    const [cronExpr, setCronExpr] = useState('0 9 * * 1');
    const [endsAt, setEndsAt] = useState('');
    const [maxOccurrences, setMaxOccurrences] = useState<FieldNumber>(null);
    // Overlap limit — blank = no limit (the template starts without one).
    const [maxOpenInstances, setMaxOpenInstances] = useState('');
    // FU-7 — friendly RRULE controls. Defaults match the original
    // single-frequency picker behaviour: 9:00, Monday-only for Weekly,
    // 1st-of-month for Monthly.
    const [timeOfDay, setTimeOfDay] = useState('09:00');
    const [daysOfWeek, setDaysOfWeek] = useState<DayOfWeek[]>(['MO']);
    const [dayOfMonth, setDayOfMonth] = useState<FieldNumber>(1);
    // The zone of the page: the one saved in Settings, or the browser's. `null` until typed over.
    const pageTimeZone = usePageTimeZone();
    const [typedTimeZone, setTypedTimeZone] = useState<string | null>(null);
    const timezone = typedTimeZone ?? pageTimeZone ?? detectBrowserTimezone();
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const ruleString = useMemo(() => {
        if (frequency === 'CRON') return cronExpr.trim();
        if (frequency === 'CUSTOM') return customRule.trim();
        const parts: string[] = [`FREQ=${frequency}`];
        // Parse HH:MM → BYHOUR + BYMINUTE. Blank is refused by `isValidRule`:
        // without BYHOUR the rule takes its time of day from the slot that last
        // fired, and a slot moved by a spring-forward gap (02:30 → 03:30) would
        // then keep the moved time for good (see `nextOccurrenceFromRule`).
        const match = TIME_OF_DAY_PATTERN.exec(timeOfDay.trim());
        if (match) {
            const hour = Math.min(23, Math.max(0, parseInt(match[1], 10) || 0));
            const minute = Math.min(59, Math.max(0, parseInt(match[2], 10) || 0));
            parts.push(`BYHOUR=${hour}`, `BYMINUTE=${minute}`);
        }
        if (frequency === 'WEEKLY' && daysOfWeek.length > 0) {
            parts.push(`BYDAY=${daysOfWeek.join(',')}`);
        }
        if (frequency === 'MONTHLY' && typeof dayOfMonth === 'number') {
            parts.push(`BYMONTHDAY=${atMost(LAST_DAY_OF_MONTH, dayOfMonth)}`);
        }
        return parts.join(';');
    }, [frequency, customRule, cronExpr, timeOfDay, daysOfWeek, dayOfMonth]);

    const isValidRule = useMemo(() => {
        // Lightweight client-side check — fully validated server-side
        // (RRULE via the `rrule` package, cron via parseCron) on
        // `TasksService.setRecurring`.
        if (!ruleString) return false;
        if (frequency === 'CRON') {
            return ruleString.split(/\s+/).length === 5;
        }
        if (!/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY|HOURLY|MINUTELY|SECONDLY)/.test(ruleString)) {
            return false;
        }
        if (frequency === 'WEEKLY' && daysOfWeek.length === 0) return false;
        // Custom carries its own BYHOUR (the time field is hidden there).
        if (frequency !== 'CUSTOM' && !TIME_OF_DAY_PATTERN.test(timeOfDay.trim())) return false;
        return true;
    }, [ruleString, frequency, daysOfWeek, timeOfDay]);

    const toggleDay = (day: DayOfWeek) => {
        setDaysOfWeek((prev) =>
            prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
        );
    };

    const maxOpen = parseMaxOpenInstances(maxOpenInstances);

    const unreadableFields = () => {
        const labels: string[] = [];
        if (frequency === 'MONTHLY' && dayOfMonth instanceof UnreadableNumber) {
            labels.push(t('dayOfMonth'));
        }
        if (maxOccurrences instanceof UnreadableNumber) labels.push(t('maxOccurrences'));
        return labels;
    };

    const handleSave = () => {
        if (!maxOpen.ok) return;
        const unreadable = unreadableFields();
        if (unreadable.length > 0) {
            setError(tNumbers('wholeNumbersNeeded', { fields: unreadable.join(', ') }));
            return;
        }
        if (!isValidRule) {
            setError(
                frequency === 'WEEKLY' && daysOfWeek.length === 0
                    ? t('errorPickWeekday')
                    : frequency === 'CRON'
                      ? t('errorInvalidCron')
                      : frequency !== 'CUSTOM' && !TIME_OF_DAY_PATTERN.test(timeOfDay.trim())
                        ? t('errorTimeRequired')
                        : t('errorInvalidRule'),
            );
            return;
        }
        setError(null);
        startTransition(() => {
            void (async () => {
                try {
                    // XOR on the wire: the cron dialect goes in
                    // `recurrenceCron`, everything else is an RRULE.
                    // Sending both is a 400 by service validation.
                    await setTaskRecurringAction(task.id, {
                        recurrenceRule: frequency === 'CRON' ? undefined : ruleString,
                        recurrenceCron: frequency === 'CRON' ? ruleString : undefined,
                        // The dispatcher evaluates both dialects in
                        // `recurrenceTimezone`. This form's cron field is
                        // written in UTC (its hint says so), so a cron
                        // cadence is filed with 'UTC' rather than the
                        // browser zone; an RRULE's times are local.
                        recurrenceTimezone: frequency === 'CRON' ? 'UTC' : timezone || undefined,
                        // End of the chosen day in the template's zone (the last day runs).
                        recurrenceEndsAt: endsAt
                            ? recurrenceEndsAtFor(endsAt, frequency === 'CRON' ? 'UTC' : timezone)
                            : undefined,
                        recurrenceMaxOccurrences:
                            typeof maxOccurrences === 'number'
                                ? atMost(MAX_OCCURRENCES, maxOccurrences)
                                : undefined,
                        // Only sent when set: a new template has no limit to keep or clear.
                        ...(maxOpen.ok && maxOpen.value !== null
                            ? { recurrenceMaxOpenInstances: maxOpen.value }
                            : {}),
                    });
                    setOpen(false);
                    router.refresh();
                } catch (err) {
                    setError(readableErrorMessage(err, t('saveError')));
                }
            })();
        });
    };

    const FREQUENCY_LABEL: Record<Frequency, string> = {
        DAILY: t('daily'),
        WEEKLY: t('weekly'),
        MONTHLY: t('monthly'),
        CUSTOM: t('custom'),
        CRON: t('cron'),
    };

    if (!open) {
        return (
            <section className={SECTION_CLASS} data-testid="task-recurring-section">
                <h2 className={HEADING_CLASS}>
                    <Repeat className="w-3.5 h-3.5" />
                    {t('section')}
                </h2>
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('inactiveHint')}
                </p>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setOpen(true)}
                    data-testid="task-recurring-promote"
                >
                    {t('promoteToRecurring')}
                </Button>
            </section>
        );
    }

    return (
        <section className={SECTION_CLASS} data-testid="task-recurring-section">
            <h2 className={HEADING_CLASS}>
                <Repeat className="w-3.5 h-3.5" />
                {t('promoteToRecurring')}
            </h2>
            <AccountRequiredNote action="schedule" className="mb-3" />
            <div className="grid grid-cols-1 @md/main:grid-cols-2 gap-3">
                <Field htmlFor="task-recurring-frequency" label={t('frequency')}>
                    <Select
                        id="task-recurring-frequency"
                        value={frequency}
                        onValueChange={(next) => setFrequency(next as Frequency)}
                        disabled={pending}
                        size="xs"
                        data-testid="task-recurring-frequency"
                    >
                        {(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((f) => (
                            <option key={f} value={f}>
                                {FREQUENCY_LABEL[f]}
                            </option>
                        ))}
                    </Select>
                </Field>
                {frequency === 'CUSTOM' && (
                    <Field htmlFor="task-recurring-custom-rule" label={t('custom')}>
                        <Input
                            id="task-recurring-custom-rule"
                            type="text"
                            value={customRule}
                            onChange={(e) => setCustomRule(e.target.value)}
                            placeholder="FREQ=WEEKLY;BYDAY=MO,WE,FR"
                            disabled={pending}
                            variant="form"
                            className={`${FIELD_CLASS} font-mono`}
                        />
                    </Field>
                )}
                {frequency === 'CRON' && (
                    <Field
                        htmlFor="task-recurring-cron"
                        label={t('cron')}
                        className="@md/main:col-span-2"
                    >
                        <Input
                            id="task-recurring-cron"
                            type="text"
                            dir="ltr"
                            value={cronExpr}
                            onChange={(e) => setCronExpr(e.target.value)}
                            placeholder="0 9 * * 1"
                            disabled={pending}
                            variant="form"
                            className={`${FIELD_CLASS} font-mono`}
                            data-testid="task-recurring-cron"
                        />
                        <p className="mt-1 text-[10px] leading-relaxed text-text-muted dark:text-text-muted-dark">
                            {t('cronHint')}
                        </p>
                    </Field>
                )}
                {frequency !== 'CUSTOM' && frequency !== 'CRON' && (
                    <Field htmlFor="task-recurring-time" label={t('timeOfDay')}>
                        <Input
                            id="task-recurring-time"
                            type="time"
                            value={timeOfDay}
                            onChange={(e) => setTimeOfDay(e.target.value)}
                            disabled={pending}
                            required
                            aria-invalid={!TIME_OF_DAY_PATTERN.test(timeOfDay.trim())}
                            aria-describedby={
                                TIME_OF_DAY_PATTERN.test(timeOfDay.trim())
                                    ? undefined
                                    : 'task-recurring-time-required'
                            }
                            variant="form"
                            className={FIELD_CLASS}
                        />
                        {!TIME_OF_DAY_PATTERN.test(timeOfDay.trim()) && (
                            <p
                                id="task-recurring-time-required"
                                role="alert"
                                className="mt-1 text-[10px] leading-relaxed text-danger"
                                data-testid="task-recurring-time-required"
                            >
                                {t('errorTimeRequired')}
                            </p>
                        )}
                    </Field>
                )}
                {frequency === 'WEEKLY' && (
                    <div className="@md/main:col-span-2">
                        <span className={FIELD_LABEL_CLASS}>{t('dayOfWeek')}</span>
                        <div className="flex flex-wrap gap-1">
                            {DAYS_OF_WEEK.map((day, index) => {
                                const active = daysOfWeek.includes(day);
                                return (
                                    <button
                                        key={day}
                                        type="button"
                                        aria-pressed={active}
                                        disabled={pending}
                                        onClick={() => toggleDay(day)}
                                        className={`text-xs px-2 h-8 rounded-lg border transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                            active
                                                ? 'border-primary bg-primary/10 text-primary'
                                                : 'border-border dark:border-border-secondary-dark bg-card dark:bg-card-primary-dark text-text-secondary dark:text-text-secondary-dark hover:border-border-secondary dark:hover:border-white/40'
                                        }`}
                                    >
                                        {dayNames[index]}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                {frequency === 'MONTHLY' && (
                    <Field htmlFor="task-recurring-day-of-month" label={t('dayOfMonth')}>
                        <NumberInput
                            id="task-recurring-day-of-month"
                            value={dayOfMonth}
                            onChange={setDayOfMonth}
                            min={1}
                            max={LAST_DAY_OF_MONTH}
                            isWhole
                            staysInside
                            disabled={pending}
                            variant="form"
                            className={NUMBER_FIELD_CLASS}
                        />
                    </Field>
                )}
                {frequency !== 'CUSTOM' && frequency !== 'CRON' && (
                    <Field htmlFor="task-recurring-timezone" label={t('timezone')}>
                        <Input
                            id="task-recurring-timezone"
                            type="text"
                            value={timezone}
                            onChange={(e) => setTypedTimeZone(e.target.value)}
                            placeholder="UTC"
                            disabled={pending}
                            variant="form"
                            className={`${FIELD_CLASS} font-mono`}
                            list="task-tz-suggestions"
                        />
                        <datalist id="task-tz-suggestions">
                            <option value="UTC" />
                            <option value="America/New_York" />
                            <option value="America/Los_Angeles" />
                            <option value="Europe/London" />
                            <option value="Europe/Berlin" />
                            <option value="Asia/Tokyo" />
                            <option value="Asia/Singapore" />
                            <option value="Australia/Sydney" />
                        </datalist>
                    </Field>
                )}
                <Field htmlFor="task-recurring-ends-at" label={t('endsAt')}>
                    <Input
                        id="task-recurring-ends-at"
                        type="date"
                        value={endsAt}
                        onChange={(e) => setEndsAt(e.target.value)}
                        disabled={pending}
                        variant="form"
                        className={FIELD_CLASS}
                    />
                </Field>
                <Field htmlFor="task-recurring-max" label={t('maxOccurrences')}>
                    <NumberInput
                        id="task-recurring-max"
                        value={maxOccurrences}
                        onChange={setMaxOccurrences}
                        min={1}
                        max={MAX_OCCURRENCES}
                        isWhole
                        staysInside
                        placeholder="∞"
                        disabled={pending}
                        variant="form"
                        className={NUMBER_FIELD_CLASS}
                    />
                </Field>
                <div className="@md/main:col-span-2">
                    <MaxOpenInstancesField
                        id="task-recurring-max-open"
                        value={maxOpenInstances}
                        onChange={setMaxOpenInstances}
                        disabled={pending}
                    />
                </div>
            </div>
            <p className="text-[11px] font-mono break-all text-text-muted dark:text-text-muted-dark">
                {t('rulePreview')}: {ruleString || '—'}
                {!isValidRule && ruleString && (
                    <span className="text-danger ms-2">· {t('ruleInvalid')}</span>
                )}
            </p>
            <div className="flex items-center gap-2 pt-2 border-t border-border/40 dark:border-border-dark/40">
                <Button
                    type="button"
                    size="sm"
                    onClick={handleSave}
                    disabled={pending || !isValidRule || !maxOpen.ok}
                    data-testid="task-recurring-save"
                >
                    {pending ? '…' : t('save')}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setOpen(false)}
                    disabled={pending}
                >
                    {t('cancel')}
                </Button>
            </div>
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}
