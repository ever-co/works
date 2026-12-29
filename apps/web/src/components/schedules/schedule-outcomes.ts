import {
    Ban,
    CheckCircle2,
    CircleHelp,
    Clock,
    Loader2,
    PauseCircle,
    XCircle,
    type LucideIcon,
} from 'lucide-react';
import type { ScheduleOccurrenceOutcome } from '@/lib/api/schedules';

export type OutcomeLabelKey =
    'upcoming' | 'paused' | 'running' | 'ran' | 'failed' | 'didNotRun' | 'unknown';

interface OutcomeLook {
    icon: LucideIcon;
    /** Under `dashboard.schedules.calendar.outcomes`. */
    labelKey: OutcomeLabelKey;
    /** The chip: its border and background. */
    chip: string;
    /** The icon and the word. */
    text: string;
}

const NEUTRAL_CHIP =
    'border-border bg-card hover:bg-surface-secondary dark:border-border-dark dark:bg-card-primary-dark dark:hover:bg-surface-secondary-dark';
const QUIET_CHIP =
    'border-dashed border-border bg-surface-secondary/50 hover:bg-surface-secondary dark:border-border-dark dark:bg-surface-secondary-dark/50 dark:hover:bg-surface-secondary-dark';
const NEUTRAL_TEXT = 'text-text-secondary dark:text-text-secondary-dark';

/** How each outcome looks. Always an icon and a word, so colour is never the only sign. */
export const OUTCOME_LOOKS: Record<ScheduleOccurrenceOutcome, OutcomeLook> = {
    upcoming: { icon: Clock, labelKey: 'upcoming', chip: NEUTRAL_CHIP, text: NEUTRAL_TEXT },
    paused: { icon: PauseCircle, labelKey: 'paused', chip: QUIET_CHIP, text: NEUTRAL_TEXT },
    running: {
        icon: Loader2,
        labelKey: 'running',
        chip: NEUTRAL_CHIP,
        text: 'text-blue-700 dark:text-blue-300',
    },
    ran: {
        icon: CheckCircle2,
        labelKey: 'ran',
        chip: NEUTRAL_CHIP,
        text: 'text-emerald-700 dark:text-emerald-300',
    },
    failed: {
        icon: XCircle,
        labelKey: 'failed',
        chip: 'border-red-300 bg-red-50 hover:bg-red-100 dark:border-red-900 dark:bg-red-900/20 dark:hover:bg-red-900/40',
        text: 'text-red-700 dark:text-red-300',
    },
    'did-not-run': {
        icon: Ban,
        labelKey: 'didNotRun',
        chip: 'border-amber-300 bg-amber-50 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-900/20 dark:hover:bg-amber-900/40',
        text: 'text-amber-700 dark:text-amber-300',
    },
    unknown: { icon: CircleHelp, labelKey: 'unknown', chip: QUIET_CHIP, text: NEUTRAL_TEXT },
};
