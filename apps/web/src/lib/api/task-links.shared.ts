import type { TaskStatus } from './tasks';

export type TaskLinkKind =
    | 'blocked-by'
    | 'blocks'
    | 'related'
    | 'duplicates'
    | 'duplicated-by'
    | 'follow-up-of'
    | 'followed-up-by';

/** The kinds a person can choose from one Task; the other two are read from the other end. */
export type NewTaskLinkKind = Exclude<TaskLinkKind, 'duplicated-by' | 'followed-up-by'>;

export interface TaskLink {
    id: string;
    kind: TaskLinkKind;
    /** The Task whose route removes the link: this one, or the other end of a link made there. */
    heldByTaskId: string;
    task: { id: string; slug: string; title: string; status: TaskStatus };
    canRemove: boolean;
}

/** `GET /api/tasks/:id/links`. */
export interface TaskLinks {
    links: TaskLink[];
    /** Tasks this one waits for that the reader may not open. */
    hiddenBlockers: number;
    canAdd: boolean;
}
