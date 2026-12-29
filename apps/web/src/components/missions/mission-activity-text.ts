import type { useTranslations } from 'next-intl';
import type { MissionActivityEntry, MissionOutcome } from '@/lib/api/missions';

/** Why a run filed no Tasks, as its record stores it (agent-side `MissionNothingToFileReason`). */
const NOTHING_TO_FILE_TEXTS = {
    'no-app-work': 'output.nothingToFile',
    'repo-isolation-off': 'output.repoIsolationOff',
    'repo-agent-cannot-open-pull-requests': 'output.repoAgentCannotOpenPullRequests',
    'repo-agent-merge-allowed': 'output.repoAllowsAgentMerge',
    'nothing-new': 'toasts.runNow.no-tasks',
} as const;

type NothingToFileReason = keyof typeof NOTHING_TO_FILE_TEXTS;

/** The verdicts a completed Mission may carry, named like the badge beside its title. */
const OUTCOMES: readonly MissionOutcome[] = [
    'succeeded',
    'partially_succeeded',
    'failed',
    'cancelled',
    'superseded',
];

export type MissionTranslator = ReturnType<typeof useTranslations<'dashboard.missionDetail'>>;

export interface MissionActivityText {
    /** What happened, in one sentence. */
    title: string;
    /** What it made, or why it stopped. */
    notes: string[];
}

function isOutcome(outcome: string | undefined): outcome is MissionOutcome {
    return OUTCOMES.some((known) => known === outcome);
}

function isNothingToFileReason(reason: string | undefined): reason is NothingToFileReason {
    return reason !== undefined && Object.hasOwn(NOTHING_TO_FILE_TEXTS, reason);
}

function completedText(entry: MissionActivityEntry, t: MissionTranslator): MissionActivityText {
    const { outcome } = entry.details;
    if (!isOutcome(outcome)) return { title: t('toasts.completed'), notes: [] };
    return {
        title: t('activity.completedAs', { outcome: t(`outcomes.${outcome}`) }),
        notes: [],
    };
}

function scheduledRunTitle(outcome: string | undefined, t: MissionTranslator): string {
    if (outcome === 'no-ideas') return t('activity.ranNoIdeas');
    if (outcome === 'no-tasks') return t('activity.ranNoTasks');
    return t('activity.ran');
}

function otherRunTitle(outcome: string | undefined, t: MissionTranslator): string {
    if (outcome === 'no-ideas') return t('activity.otherRun.noIdeas');
    if (outcome === 'no-tasks') return t('activity.otherRun.noTasks');
    return t('activity.otherRun.ran');
}

/** Only a run from before its trigger was stored is read by the type the Mission has today. */
function ranOnSchedule(entry: MissionActivityEntry, isScheduled: boolean): boolean {
    const { trigger } = entry.details;
    if (trigger === undefined) return isScheduled;
    return trigger === 'schedule';
}

/**
 * The new Ideas are not repeated here: they have an event of their own just before the run's. A
 * run that no schedule started has none to name, so its row starts with what the run made.
 */
function runText(
    entry: MissionActivityEntry,
    isScheduled: boolean,
    t: MissionTranslator,
): MissionActivityText {
    const { outcome, ideasQueued = 0, tasksFiled = 0 } = entry.details;
    const notes: string[] = [];
    if (ideasQueued > 0) notes.push(t('activity.ideasQueued', { count: ideasQueued }));
    if (tasksFiled > 0) notes.push(t('activity.tasksFiled', { count: tasksFiled }));
    if (ranOnSchedule(entry, isScheduled)) return { title: scheduledRunTitle(outcome, t), notes };
    const [firstNote, ...otherNotes] = notes;
    if (firstNote !== undefined) return { title: firstNote, notes: otherNotes };
    return { title: otherRunTitle(outcome, t), notes };
}

function cappedText(entry: MissionActivityEntry, t: MissionTranslator): MissionActivityText {
    const { outstanding, cap } = entry.details;
    if (outstanding === undefined || cap === undefined) {
        return { title: t('toasts.runNow.cap-hit'), notes: [] };
    }
    return { title: t('activity.capped', { outstanding, cap }), notes: [] };
}

function nothingToFileText(entry: MissionActivityEntry, t: MissionTranslator): MissionActivityText {
    const { reason, message } = entry.details;
    const title = t('activity.nothingToFile');
    if (isNothingToFileReason(reason)) return { title, notes: [t(NOTHING_TO_FILE_TEXTS[reason])] };
    return { title, notes: message ? [message] : [] };
}

function failedText(entry: MissionActivityEntry, t: MissionTranslator): MissionActivityText {
    const { message } = entry.details;
    return { title: t('activity.failed'), notes: message ? [message] : [] };
}

/** What the Activity box says about one event of a Mission. */
export function missionActivityText(
    entry: MissionActivityEntry,
    isScheduled: boolean,
    t: MissionTranslator,
): MissionActivityText {
    switch (entry.actionType) {
        case 'mission_created':
            return { title: t('activity.created'), notes: [] };
        case 'mission_paused':
            return { title: t('toasts.paused'), notes: [] };
        case 'mission_resumed':
            return { title: t('toasts.resumed'), notes: [] };
        case 'mission_completed':
            return completedText(entry, t);
        case 'mission_failed':
            return failedText(entry, t);
        case 'mission_tick_capped':
            return cappedText(entry, t);
        case 'mission_nothing_to_file':
            return nothingToFileText(entry, t);
        case 'idea_generated':
            return {
                title: t('activity.ideasAdded', { count: entry.details.count ?? 0 }),
                notes: [],
            };
        default:
            return runText(entry, isScheduled, t);
    }
}
