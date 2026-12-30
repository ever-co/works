'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Plus, Search } from 'lucide-react';
import {
    addTaskLinkAction,
    findTasksToLinkAction,
    type TaskLinkRefusal,
    type TasksToLinkResult,
    type TaskToLink,
} from '@/app/actions/task-links';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import type { NewTaskLinkKind, TaskLink } from '@/lib/api/task-links.shared';
import { alreadyLinkedTaskIds, NEW_TASK_LINK_KINDS, TASK_LINK_KIND_KEYS } from './task-link-kinds';

const SEARCH_DEBOUNCE_MS = 250;
const NOTE = 'py-8 text-center text-xs text-text-muted dark:text-text-muted-dark';

/** Choose how this Task is linked, then the other Task: picking one makes the link. */
export function TaskLinkDialog({
    taskId,
    taskSlug,
    links,
    open,
    onClose,
    onLinked,
}: {
    taskId: string;
    taskSlug: string;
    links: readonly TaskLink[];
    open: boolean;
    onClose: () => void;
    onLinked: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage.links');
    const [kind, setKind] = useState<NewTaskLinkKind>('blocked-by');
    const [linkingId, setLinkingId] = useState<string | null>(null);
    const [refusal, setRefusal] = useState<TaskLinkRefusal | null>(null);

    const close = () => {
        if (linkingId) return;
        setRefusal(null);
        onClose();
    };

    const link = async (other: TaskToLink) => {
        setLinkingId(other.id);
        setRefusal(null);
        const result = await addTaskLinkAction(taskId, kind, other.id).catch(() => ({
            ok: false as const,
            reason: 'failed' as const,
        }));
        setLinkingId(null);
        if (!result.ok) {
            setRefusal(result.reason);
            return;
        }
        onClose();
        onLinked();
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="max-w-md p-5">
                <DialogClose onClose={close} />
                <DialogHeader className="mb-3">
                    <DialogTitle className="text-sm font-semibold text-text dark:text-text-dark">
                        {t('dialog.title', { slug: taskSlug })}
                    </DialogTitle>
                </DialogHeader>

                <Select
                    size="sm"
                    value={kind}
                    disabled={linkingId !== null}
                    aria-label={t('dialog.kind')}
                    data-testid="task-link-kind"
                    className="mb-2 w-full"
                    onValueChange={(value) => setKind(value as NewTaskLinkKind)}
                >
                    {NEW_TASK_LINK_KINDS.map((option) => (
                        <option key={option} value={option}>
                            {t(TASK_LINK_KIND_KEYS[option])}
                        </option>
                    ))}
                </Select>
                <TasksToLink
                    taskId={taskId}
                    taken={alreadyLinkedTaskIds(links, kind)}
                    linkingId={linkingId}
                    onPick={(other) => void link(other)}
                />

                {refusal && (
                    <p className="mt-3 text-xs text-danger" role="alert">
                        {t(`refusal.${refusal}`)}
                    </p>
                )}
                <div className="mt-4 flex justify-end">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={linkingId !== null}
                        onClick={close}
                    >
                        {t('dialog.cancel')}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** The search and its results. Mounted with the open dialog, so every opening starts afresh. */
function TasksToLink({
    taskId,
    taken,
    linkingId,
    onPick,
}: {
    taskId: string;
    taken: ReadonlySet<string>;
    linkingId: string | null;
    onPick: (task: TaskToLink) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.links');
    const [search, setSearch] = useState('');
    /** `null` until the first answer is here. */
    const [found, setFound] = useState<TasksToLinkResult | null>(null);

    useEffect(() => {
        let current = true;
        const read = async () => {
            const answer = await findTasksToLinkAction(taskId, search).catch(() => ({
                ok: false as const,
            }));
            if (current) setFound(answer);
        };
        const timer = setTimeout(() => void read(), search ? SEARCH_DEBOUNCE_MS : 0);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [taskId, search]);

    return (
        <>
            <div className="relative">
                <Search
                    className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted dark:text-text-muted-dark"
                    aria-hidden
                />
                <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t('dialog.search')}
                    aria-label={t('dialog.search')}
                    className="h-8 w-full rounded-lg border border-border dark:border-border-dark bg-transparent ps-8 pe-2 text-sm text-text dark:text-text-dark placeholder:text-text-muted dark:placeholder:text-text-muted-dark outline-none focus-visible:border-border-hover dark:focus-visible:border-border-hover-dark"
                />
            </div>
            <div className="mt-3 max-h-72 overflow-y-auto">
                <FoundTasks
                    found={found}
                    searched={search.trim() !== ''}
                    taken={taken}
                    linkingId={linkingId}
                    onPick={onPick}
                />
            </div>
        </>
    );
}

function FoundTasks({
    found,
    searched,
    taken,
    linkingId,
    onPick,
}: {
    found: TasksToLinkResult | null;
    searched: boolean;
    taken: ReadonlySet<string>;
    linkingId: string | null;
    onPick: (task: TaskToLink) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.links');
    const tStatus = useTranslations('dashboard.tasksPage.status');

    if (!found) {
        return (
            <p className={NOTE} role="status">
                <Loader2 className="me-2 inline h-3.5 w-3.5 animate-spin" aria-hidden />
                {t('dialog.loading')}
            </p>
        );
    }
    if (!found.ok) {
        return (
            <p className="py-8 text-center text-xs text-danger" role="alert">
                {t('dialog.loadFailed')}
            </p>
        );
    }

    const tasks = found.tasks.filter((task) => !taken.has(task.id));
    if (tasks.length === 0) {
        return <p className={NOTE}>{searched ? t('dialog.noMatch') : t('dialog.none')}</p>;
    }
    return (
        <>
            <ul className="space-y-1.5">
                {tasks.map((task) => {
                    const PickIcon = linkingId === task.id ? Loader2 : Plus;
                    return (
                        <li key={task.id}>
                            <button
                                type="button"
                                disabled={linkingId !== null}
                                onClick={() => onPick(task)}
                                className="flex w-full items-center gap-2 rounded-lg border border-border dark:border-border-dark px-2.5 py-2 text-start transition-colors outline-none hover:bg-surface-hover dark:hover:bg-surface-hover-dark focus-visible:border-border-hover dark:focus-visible:border-border-hover-dark disabled:opacity-50"
                            >
                                <span className="shrink-0 font-mono text-[11px] text-text-muted dark:text-text-muted-dark">
                                    {task.slug}
                                </span>
                                <span
                                    dir="auto"
                                    className="min-w-0 flex-1 truncate text-sm text-text dark:text-text-dark"
                                >
                                    {task.title}
                                </span>
                                <span className="shrink-0 text-[10px] uppercase tracking-wide text-text-muted">
                                    {tStatus(task.status)}
                                </span>
                                <PickIcon
                                    className={
                                        linkingId === task.id
                                            ? 'h-3.5 w-3.5 shrink-0 animate-spin text-text-muted'
                                            : 'h-3.5 w-3.5 shrink-0 text-text-muted'
                                    }
                                    aria-hidden
                                />
                            </button>
                        </li>
                    );
                })}
            </ul>
            {found.hasMore && <p className="mt-2 text-xs text-text-muted">{t('dialog.more')}</p>}
        </>
    );
}
