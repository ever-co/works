import type { FeedActorDto } from '@ever-works/contracts';
import { actorAgentIdOf, resolveFeedActor, type FeedAgentRef } from '../activity-log/feed-actor';
import type { ActivityLog } from '../entities/activity-log.entity';
import { looksLikeEmailAddress, type ChatAuthorNames } from './task-chat-author-names';

/** Who did what one row of a Task's history says. */
export interface TaskHistoryActor {
    kind: FeedActorDto['kind'];
    /** `null` when there is no name to show, never an e-mail address. */
    name: string | null;
}

/** One row of a Task's history. The reader's own rows carry every column of the log besides. */
export interface TaskHistoryRow {
    id: string;
    actionType: string;
    action: string;
    status: string;
    summary: string;
    details: Record<string, unknown> | null;
    createdAt: Date;
    actor: TaskHistoryActor;
}

export interface TaskHistoryPage {
    data: TaskHistoryRow[];
    meta: { total: number };
}

/** A row can carry the database's second while the Task carries its own, more exact time. */
const HISTORY_START_SLACK_MS = 60_000;

/** The time before which nobody can have done something to the Task. */
export function taskHistoryStart(createdAt: Date): Date {
    return new Date(new Date(createdAt).getTime() - HISTORY_START_SLACK_MS);
}

/** The details a row's sentence is made of. None of them holds a text somebody wrote. */
const SENTENCE_DETAILS: ReadonlySet<string> = new Set([
    'resourceType',
    'resourceId',
    'from',
    'to',
    'force',
    'mode',
    'action',
    'scheduledAt',
    'source',
    'dispatched',
    'parked',
    'name',
]);

function isFieldChange(value: unknown): value is { before?: unknown; after?: unknown } {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    return 'before' in value || 'after' in value;
}

/** That a field changed, without what stood in it: an earlier text may not be for this reader. */
function fieldChangeWithoutValues(change: { before?: unknown; after?: unknown }): object {
    const isUnchanged = JSON.stringify(change.before) === JSON.stringify(change.after);
    if (isUnchanged) return { before: null, after: null };
    return { after: null };
}

/**
 * The details of a row somebody else caused. A detail that no sentence is made of keeps its name
 * and loses its value, so a page still sees that the row says more than its sentence would.
 */
export function detailsForOthers(
    details: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
    if (!details) return null;
    const shown: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(details)) {
        if (isFieldChange(value)) {
            shown[name] = fieldChangeWithoutValues(value);
            continue;
        }
        shown[name] = SENTENCE_DETAILS.has(name) ? value : null;
    }
    return shown;
}

const NO_AGENTS: ReadonlyMap<string, FeedAgentRef> = new Map();

async function nameToday(
    kind: TaskHistoryActor['kind'],
    row: ActivityLog,
    names: ChatAuthorNames,
): Promise<string | undefined> {
    if (kind === 'agent') return names.nameOf('agent', actorAgentIdOf(row));
    if (kind === 'user') return names.nameOf('user', row.userId);
    return undefined;
}

/** The name written with the row wins over today's: it is who the actor was at that moment. */
async function historyActor(row: ActivityLog, names: ChatAuthorNames): Promise<TaskHistoryActor> {
    const actor = resolveFeedActor(row, NO_AGENTS);
    const name = actor.label ?? (await nameToday(actor.kind, row, names));
    if (!name || looksLikeEmailAddress(name)) return { kind: actor.kind, name: null };
    return { kind: actor.kind, name };
}

export async function taskHistoryRow(
    row: ActivityLog,
    readerId: string,
    names: ChatAuthorNames,
): Promise<TaskHistoryRow> {
    const actor = await historyActor(row, names);
    if (row.userId === readerId) {
        return { ...row, details: row.details ?? null, actor };
    }
    return {
        id: row.id,
        actionType: row.actionType,
        action: row.action,
        status: row.status,
        summary: row.summary,
        details: detailsForOthers(row.details),
        createdAt: row.createdAt,
        actor,
    };
}
