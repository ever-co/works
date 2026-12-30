import type { NewTaskLinkKind, TaskLink, TaskLinkKind } from '@/lib/api/task-links.shared';

/** The name of each kind, as a key under `dashboard.tasksPage.links`. */
export const TASK_LINK_KIND_KEYS = {
    'blocked-by': 'kinds.blockedBy',
    blocks: 'kinds.blocks',
    related: 'kinds.related',
    duplicates: 'kinds.duplicates',
    'duplicated-by': 'kinds.duplicatedBy',
    'follow-up-of': 'kinds.followUpOf',
    'followed-up-by': 'kinds.followedUpBy',
} as const satisfies Record<TaskLinkKind, string>;

export const NEW_TASK_LINK_KINDS: readonly NewTaskLinkKind[] = [
    'blocked-by',
    'blocks',
    'related',
    'duplicates',
    'follow-up-of',
];

const BLOCKING_KINDS: ReadonlySet<TaskLinkKind> = new Set(['blocked-by', 'blocks']);

/**
 * The Tasks a new link of this kind cannot go to, because one is there: the same block, or any
 * relation (two Tasks have one relation at a time).
 */
export function alreadyLinkedTaskIds(
    links: readonly TaskLink[],
    kind: NewTaskLinkKind,
): Set<string> {
    const isTaken = (link: TaskLink) => {
        if (BLOCKING_KINDS.has(kind)) return link.kind === kind;
        return !BLOCKING_KINDS.has(link.kind);
    };
    return new Set(links.filter(isTaken).map((link) => link.task.id));
}
