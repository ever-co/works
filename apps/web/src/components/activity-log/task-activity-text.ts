/**
 * What a Task's activity row says, read from the kind and the details the API stores with it.
 *
 * The stored summary names the Task by its id and the kind by its code. It stays as the API writes
 * it, since other readers get it too; the web shows a sentence instead for the kinds below. A kind
 * or a shape this file does not know answers `null`, and the row keeps showing its stored summary.
 */

/** The fields a Task update records, in the order the API compares them. */
export const TASK_ACTIVITY_FIELDS = [
    'title',
    'description',
    'priority',
    'labels',
    'parentTaskId',
    'requireAllApprovers',
    'estimateMinutes',
    'dueAt',
    'startAt',
] as const;

export type TaskActivityField = (typeof TASK_ACTIVITY_FIELDS)[number];

type PlainPhraseKey =
    | 'created'
    | 'deleted'
    | 'edited'
    | 'unscheduled'
    | 'runStarted'
    | 'runWaiting'
    | 'runNotStarted'
    | 'assigneeAdded'
    | 'assigneeRemoved'
    | 'blockerAdded'
    | 'blockerRemoved'
    | 'instanceCreated'
    | 'commented';

export type TaskActivityPhrase =
    | { key: PlainPhraseKey }
    | { key: 'changed'; fields: TaskActivityField[] }
    | { key: 'scheduled'; time: string }
    | { key: 'moved'; from: string; to: string };

export interface TaskActivityRowInput {
    actionType: string;
    details?: Record<string, unknown> | null;
}

const PLAIN_KINDS: Record<string, PlainPhraseKey> = {
    task_created: 'created',
    task_deleted: 'deleted',
    task_assignee_added: 'assigneeAdded',
    task_assignee_removed: 'assigneeRemoved',
    task_blocker_added: 'blockerAdded',
    task_blocker_removed: 'blockerRemoved',
    task_commented: 'commented',
};

/** Details every Task row may carry: the Task it is about, and its title. */
const ROW_DETAILS = ['resourceType', 'resourceId', 'title'];

const RUN_DETAILS = ['action', 'agentId', 'runId', 'dispatched', 'parked'];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when the row stores nothing beyond the given details and the ones of every Task row. */
function hasOnlyDetails(details: Record<string, unknown>, known: readonly string[]): boolean {
    return Object.keys(details).every((name) => known.includes(name) || ROW_DETAILS.includes(name));
}

function isKnownField(name: string): name is TaskActivityField {
    return (TASK_ACTIVITY_FIELDS as readonly string[]).includes(name);
}

/** A changed field is stored as `{ before, after }`; the other details are about the row. */
function isFieldChange(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }
    return 'before' in value || 'after' in value;
}

/**
 * The API compares a list field such as labels by reference, so an update of a labelled Task
 * stores its labels as changed with the same list before and after.
 */
function changesValue(value: unknown): boolean {
    if (!isFieldChange(value)) {
        return false;
    }
    const change = value as Record<string, unknown>;
    return JSON.stringify(change.before) !== JSON.stringify(change.after);
}

function updatePhrase(details: Record<string, unknown>): TaskActivityPhrase {
    if ('scheduledAt' in details) {
        const scheduledAt = details.scheduledAt;
        if (typeof scheduledAt === 'string') {
            return { key: 'scheduled', time: scheduledAt };
        }
        return { key: 'unscheduled' };
    }
    const changed = Object.keys(details).filter((name) => changesValue(details[name]));
    const unknownChange = changed.some((name) => !isKnownField(name));
    if (changed.length === 0 || unknownChange) {
        return { key: 'edited' };
    }
    const fields = TASK_ACTIVITY_FIELDS.filter((field) => changed.includes(field));
    return { key: 'changed', fields };
}

/** A run row says what the job runtime did with the run: started it, parked it, or refused it. */
function runPhrase(details: Record<string, unknown>): TaskActivityPhrase | null {
    if (!hasOnlyDetails(details, RUN_DETAILS)) {
        return null;
    }
    if (details.dispatched === true) {
        return { key: 'runStarted' };
    }
    if (details.parked === true) {
        return { key: 'runWaiting' };
    }
    const refused = details.dispatched === false && details.parked === false;
    if (!refused) {
        return null;
    }
    return { key: 'runNotStarted' };
}

function transitionPhrase(details: Record<string, unknown>): TaskActivityPhrase | null {
    if (details.action === 'run') {
        return runPhrase(details);
    }
    const from = details.from;
    const to = details.to;
    const hasBothStatuses = typeof from === 'string' && typeof to === 'string';
    if (!hasBothStatuses) {
        return null;
    }
    return { key: 'moved', from, to };
}

/** A row the Task writers stamped as theirs, with the id of its Task. */
export function taskIdOf(row: TaskActivityRowInput): string | null {
    const details = row.details;
    if (!isRecord(details)) {
        return null;
    }
    const isTaskRow = details.resourceType === 'task';
    const resourceId = details.resourceId;
    const hasId = typeof resourceId === 'string' && resourceId.length > 0;
    if (!isTaskRow || !hasId) {
        return null;
    }
    return resourceId;
}

export function taskActivityPhrase(row: TaskActivityRowInput): TaskActivityPhrase | null {
    if (taskIdOf(row) === null) {
        return null;
    }
    const details = row.details as Record<string, unknown>;
    const plainKey = PLAIN_KINDS[row.actionType];
    if (plainKey) {
        return { key: plainKey };
    }
    if (row.actionType === 'task_updated') {
        return updatePhrase(details);
    }
    if (row.actionType === 'task_transitioned') {
        return transitionPhrase(details);
    }
    const startedByRunNow = row.actionType === 'schedule_executed' && details.source === 'run-now';
    if (startedByRunNow) {
        return { key: 'instanceCreated' };
    }
    return null;
}

/**
 * The Task's title when the row stores it: a created row keeps the title, and an update of the
 * title keeps the new one. Other rows store none.
 */
export function taskTitleOf(row: TaskActivityRowInput): string | null {
    const details = row.details;
    if (!isRecord(details)) {
        return null;
    }
    const title = details.title;
    if (typeof title === 'string' && title.trim().length > 0) {
        return title;
    }
    if (!isRecord(title)) {
        return null;
    }
    const after = title.after;
    if (typeof after === 'string' && after.trim().length > 0) {
        return after;
    }
    return null;
}
