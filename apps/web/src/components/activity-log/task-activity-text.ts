/**
 * What a Task's activity row says, read from the kind and the details the API stores with it.
 *
 * The stored summary names the Task by its id and the kind by its code. It stays as the API writes
 * it, since other readers get it too; the web shows a sentence instead for the kinds below. A kind
 * this file does not know, or a row with a detail its sentence would leave out (the reason a
 * schedule cancelled an occurrence, the template a Task was made from), answers `null`, and the
 * row keeps showing its stored summary.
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
    | 'reviewerRemoved'
    | 'approverRemoved'
    | 'approved'
    | 'rejected'
    | 'reviewApproved'
    | 'changesRequested'
    | 'instanceCreated'
    | 'commented';

export type TaskActivityPhrase =
    | { key: PlainPhraseKey }
    | { key: 'changed'; fields: TaskActivityField[] }
    | { key: 'scheduled'; time: string }
    | { key: 'moved'; from: string; to: string }
    | { key: 'askedToReview' | 'askedToApprove'; name: string }
    | { key: 'reviewAsked' | 'approvalAsked' };

export interface TaskActivityRowInput {
    actionType: string;
    details?: Record<string, unknown> | null;
}

/** Details every Task row may carry: the Task it is about, and its title. */
const ROW_DETAILS = ['resourceType', 'resourceId', 'title'];

interface PlainKind {
    key: PlainPhraseKey;
    /** The details its writer stores, all of which the sentence may leave out. */
    details: readonly string[];
}

const PLAIN_KINDS: Record<string, PlainKind> = {
    task_created: { key: 'created', details: ['slug'] },
    task_deleted: { key: 'deleted', details: ['slug'] },
    task_assignee_added: { key: 'assigneeAdded', details: ['assigneeType', 'assigneeId'] },
    task_assignee_removed: { key: 'assigneeRemoved', details: ['assigneeId'] },
    task_blocker_added: { key: 'blockerAdded', details: ['blockedByTaskId'] },
    task_blocker_removed: { key: 'blockerRemoved', details: ['blockId', 'blockedByTaskId'] },
    task_reviewer_removed: { key: 'reviewerRemoved', details: ['reviewerType', 'reviewerId'] },
    task_approver_removed: { key: 'approverRemoved', details: ['approverType', 'approverId'] },
    task_approved: { key: 'approved', details: [] },
    task_rejected: { key: 'rejected', details: [] },
    task_commented: { key: 'commented', details: ['messageId', 'mentions'] },
};

const MOVE_DETAILS = ['from', 'to', 'force', 'mode'];

interface AskedKind {
    named: 'askedToReview' | 'askedToApprove';
    unnamed: 'reviewAsked' | 'approvalAsked';
}

/** The `action` of an update row that says somebody was asked for something. */
const ASKED_KINDS: Record<string, AskedKind> = {
    'task.reviewer_added': { named: 'askedToReview', unnamed: 'reviewAsked' },
    'task.approver_added': { named: 'askedToApprove', unnamed: 'approvalAsked' },
};

/** The `action` of an update row that says what a reviewer answered. */
const REVIEW_KINDS: Record<string, PlainKind> = {
    'task.review_approved': { key: 'reviewApproved', details: ['action'] },
    'task.review_changes_requested': { key: 'changesRequested', details: ['action'] },
};
const ASKED_DETAILS = [
    'action',
    'reviewerType',
    'reviewerId',
    'approverType',
    'approverId',
    'name',
];
const RUN_DETAILS = ['action', 'agentId', 'runId', 'dispatched', 'parked'];
const RUN_NOW_DETAILS = [
    'source',
    'scheduleId',
    'instanceId',
    'runIds',
    'maxOpenInstances',
    'openInstances',
    'forced',
];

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

function schedulePhrase(details: Record<string, unknown>): TaskActivityPhrase | null {
    if (!hasOnlyDetails(details, ['scheduledAt'])) {
        return null;
    }
    const scheduledAt = details.scheduledAt;
    if (typeof scheduledAt === 'string') {
        return { key: 'scheduled', time: scheduledAt };
    }
    return { key: 'unscheduled' };
}

/** A row about somebody asked to review or approve stores their name when there was one. */
function askedPhrase(kind: AskedKind, details: Record<string, unknown>): TaskActivityPhrase | null {
    if (!hasOnlyDetails(details, ASKED_DETAILS)) {
        return null;
    }
    const name = details.name;
    if (typeof name !== 'string' || name.trim().length === 0) {
        return { key: kind.unnamed };
    }
    return { key: kind.named, name };
}

function updatePhrase(details: Record<string, unknown>): TaskActivityPhrase | null {
    const askedKind = ASKED_KINDS[String(details.action)];
    if (askedKind) {
        return askedPhrase(askedKind, details);
    }
    const reviewKind = REVIEW_KINDS[String(details.action)];
    if (reviewKind) {
        return plainPhrase(reviewKind, details);
    }
    if ('scheduledAt' in details) {
        return schedulePhrase(details);
    }
    const fieldChanges = Object.keys(details).filter((name) => isFieldChange(details[name]));
    if (!hasOnlyDetails(details, fieldChanges)) {
        return null;
    }
    const changed = fieldChanges.filter((name) => changesValue(details[name]));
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

function plainPhrase(kind: PlainKind, details: Record<string, unknown>): TaskActivityPhrase | null {
    if (!hasOnlyDetails(details, kind.details)) {
        return null;
    }
    return { key: kind.key };
}

function transitionPhrase(details: Record<string, unknown>): TaskActivityPhrase | null {
    if (details.action === 'run') {
        return runPhrase(details);
    }
    if (!hasOnlyDetails(details, MOVE_DETAILS)) {
        return null;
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
    const plainKind = PLAIN_KINDS[row.actionType];
    if (plainKind) {
        return plainPhrase(plainKind, details);
    }
    if (row.actionType === 'task_updated') {
        return updatePhrase(details);
    }
    if (row.actionType === 'task_transitioned') {
        return transitionPhrase(details);
    }
    const isScheduleRow = row.actionType === 'schedule_executed';
    const startedByRunNow = isScheduleRow && details.source === 'run-now';
    if (!startedByRunNow) {
        return null;
    }
    if (!hasOnlyDetails(details, RUN_NOW_DETAILS)) {
        return null;
    }
    return { key: 'instanceCreated' };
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

/**
 * The name a row gives its Task: the title when the row stores one, else the slug a created or a
 * deleted row keeps. A row with neither names no Task.
 */
export function taskNameOf(row: TaskActivityRowInput): string | null {
    const title = taskTitleOf(row);
    if (title) {
        return title;
    }
    const details = row.details;
    if (!isRecord(details)) {
        return null;
    }
    const slug = details.slug;
    if (typeof slug === 'string' && slug.trim().length > 0) {
        return slug;
    }
    return null;
}
