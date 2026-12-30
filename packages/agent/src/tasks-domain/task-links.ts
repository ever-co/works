import type { TaskBlock } from '../entities/task-block.entity';
import type { TaskRelation, TaskRelationKind } from '../entities/task-relation.entity';
import type { Task, TaskStatus } from '../entities/task.entity';

/** How another Task stands to the one being read. */
export type TaskLinkKind =
    | 'blocked-by'
    | 'blocks'
    | 'related'
    | 'duplicates'
    | 'duplicated-by'
    | 'follow-up-of'
    | 'followed-up-by';

/** One link of a Task, seen from that Task. */
export interface TaskLink {
    /** The id of the block or relation entry, which the remove routes take. */
    id: string;
    kind: TaskLinkKind;
    /** The Task whose route removes the link: this one, or the other end of a link made there. */
    heldByTaskId: string;
    task: { id: string; slug: string; title: string; status: TaskStatus };
    /** The reader owns the Task that holds the link. */
    canRemove: boolean;
}

export interface TaskLinks {
    links: TaskLink[];
    /** Unfinished Tasks this one waits for that the reader may not open: counted, never named. */
    hiddenBlockers: number;
    /** The reader owns the Task, so links can be added to it. */
    canAdd: boolean;
}

/** One stored link, turned so that it reads from the Task being looked at. */
export interface TaskLinkRow {
    id: string;
    kind: TaskLinkKind;
    heldByTaskId: string;
    otherTaskId: string;
    createdAt: Date;
}

const OUTGOING_KIND: Record<TaskRelationKind, TaskLinkKind> = {
    related: 'related',
    duplicates: 'duplicates',
    'follow-up': 'follow-up-of',
};

const INCOMING_KIND: Record<TaskRelationKind, TaskLinkKind> = {
    related: 'related',
    duplicates: 'duplicated-by',
    'follow-up': 'followed-up-by',
};

/** The block and relation entries around one Task, oldest first. */
export function taskLinkRows(
    taskId: string,
    blocks: readonly TaskBlock[],
    relations: readonly TaskRelation[],
): TaskLinkRow[] {
    const rows = [
        ...blocks.map((block) => blockRow(taskId, block)),
        ...relations.map((relation) => relationRow(taskId, relation)),
    ];
    return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

function blockRow(taskId: string, block: TaskBlock): TaskLinkRow {
    const shared = { id: block.id, heldByTaskId: block.taskId, createdAt: block.createdAt };
    if (block.taskId === taskId) {
        return { ...shared, kind: 'blocked-by', otherTaskId: block.blockedByTaskId };
    }
    return { ...shared, kind: 'blocks', otherTaskId: block.taskId };
}

function relationRow(taskId: string, relation: TaskRelation): TaskLinkRow {
    const shared = {
        id: relation.id,
        heldByTaskId: relation.taskId,
        createdAt: relation.createdAt,
    };
    if (relation.taskId === taskId) {
        const kind = OUTGOING_KIND[relation.kind];
        return { ...shared, kind, otherTaskId: relation.relatedTaskId };
    }
    return { ...shared, kind: INCOMING_KIND[relation.kind], otherTaskId: relation.taskId };
}

/** The blocking Tasks that are not among those the reader may open. */
export function hiddenBlockerIds(
    rows: readonly TaskLinkRow[],
    readable: readonly Task[],
): string[] {
    const readableIds = new Set(readable.map((other) => other.id));
    return rows
        .filter((row) => row.kind === 'blocked-by' && !readableIds.has(row.otherTaskId))
        .map((row) => row.otherTaskId);
}

/** The links a reader sees: the ones whose other Task is among those they may open. */
export function describeTaskLinks(
    task: Task,
    rows: readonly TaskLinkRow[],
    readable: readonly Task[],
    hiddenBlockers: number,
    readerUserId: string,
): TaskLinks {
    const others = new Map(readable.map((other) => [other.id, other]));
    const links: TaskLink[] = [];
    for (const row of rows) {
        const other = others.get(row.otherTaskId);
        if (!other) continue;
        const holder = row.heldByTaskId === task.id ? task : other;
        links.push({
            id: row.id,
            kind: row.kind,
            heldByTaskId: row.heldByTaskId,
            task: { id: other.id, slug: other.slug, title: other.title, status: other.status },
            canRemove: holder.userId === readerUserId,
        });
    }
    return { links, hiddenBlockers, canAdd: task.userId === readerUserId };
}
