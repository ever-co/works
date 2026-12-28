'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { CheckCircle2, Circle, Link2, Loader2, X } from 'lucide-react';
import { removeTaskLinkAction, type TaskLinkRefusal } from '@/app/actions/task-links';
import { Button } from '@/components/ui/button';
import { Link, useRouter } from '@/i18n/navigation';
import type { TaskLink, TaskLinkKind, TaskLinks } from '@/lib/api/task-links.shared';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import { TaskLinkDialog } from './TaskLinkDialog';
import { TASK_LINK_KIND_KEYS } from './task-link-kinds';

const KIND_ORDER: readonly TaskLinkKind[] = [
    'blocked-by',
    'blocks',
    'related',
    'duplicates',
    'duplicated-by',
    'follow-up-of',
    'followed-up-by',
];

const CARD =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5';

export function TaskLinksLoading() {
    const t = useTranslations('dashboard.tasksPage.links');
    return (
        <section className={CARD} aria-busy="true">
            <h2 className="mb-3 text-sm font-medium text-text dark:text-text-dark">
                {t('section')}
            </h2>
            <p className="flex items-center gap-2 text-xs text-text-muted" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {t('loading')}
            </p>
        </section>
    );
}

/**
 * Which Tasks this one waits for, holds up or belongs with (task-tracking spec FR-21), each a way
 * to open the other Task. `state: null` = the read failed.
 */
export function TaskLinksSection({
    taskId,
    taskSlug,
    state,
}: {
    taskId: string;
    taskSlug: string;
    state: TaskLinks | null;
}) {
    const t = useTranslations('dashboard.tasksPage.links');
    const router = useRouter();
    const [reloading, startReload] = useTransition();
    const [adding, setAdding] = useState(false);
    const [removingId, setRemovingId] = useState<string | null>(null);
    const [refusal, setRefusal] = useState<TaskLinkRefusal | null>(null);

    const reload = () => startReload(() => router.refresh());

    const remove = async (link: TaskLink) => {
        setRemovingId(link.id);
        setRefusal(null);
        const { id, kind, heldByTaskId } = link;
        const result = await removeTaskLinkAction({ id, kind, heldByTaskId }).catch(() => ({
            ok: false as const,
            reason: 'failed' as const,
        }));
        setRemovingId(null);
        if (!result.ok) {
            setRefusal(result.reason);
            return;
        }
        reload();
    };

    if (!state) {
        return (
            <section className={CARD} data-testid="task-links-section">
                <h2 className="mb-3 text-sm font-medium text-text dark:text-text-dark">
                    {t('section')}
                </h2>
                <div className="flex flex-wrap items-center gap-3">
                    <p className="text-xs text-danger" role="alert">
                        {t('unavailable')}
                    </p>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={reloading}
                        onClick={reload}
                    >
                        {t('retry')}
                    </Button>
                </div>
            </section>
        );
    }

    const { links, hiddenBlockers, canAdd } = state;
    const isEmpty = links.length === 0 && hiddenBlockers === 0;
    const groups = KIND_ORDER.map((kind) => ({
        kind,
        links: links.filter((link) => link.kind === kind),
    })).filter((group) => group.links.length > 0);

    return (
        <section className={CARD} data-testid="task-links-section">
            <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-sm font-medium text-text dark:text-text-dark">
                    {t('section')}
                </h2>
                {canAdd && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-xs gap-1.5"
                        data-testid="task-links-add"
                        onClick={() => setAdding(true)}
                    >
                        <Link2 className="h-3.5 w-3.5" aria-hidden />
                        {t('add')}
                    </Button>
                )}
            </div>

            {isEmpty && <p className="text-xs text-text-muted">{t('empty')}</p>}

            <div className="space-y-4">
                {groups.map((group) => (
                    <div key={group.kind}>
                        <h3 className="mb-1.5 text-xs font-medium text-text-secondary dark:text-text-secondary-dark">
                            {t(TASK_LINK_KIND_KEYS[group.kind])}
                        </h3>
                        <ul className="space-y-1.5">
                            {group.links.map((link) => (
                                <TaskLinkRow
                                    key={link.id}
                                    link={link}
                                    removing={removingId === link.id}
                                    disabled={removingId !== null || reloading}
                                    onRemove={() => void remove(link)}
                                />
                            ))}
                        </ul>
                    </div>
                ))}
            </div>

            {hiddenBlockers > 0 && (
                <p className="mt-3 text-xs text-text-muted" data-testid="task-links-hidden">
                    {t('hiddenBlockers', { count: hiddenBlockers })}
                </p>
            )}
            {refusal && (
                <p className="mt-3 text-xs text-danger" role="alert">
                    {t(`refusal.${refusal}`)}
                </p>
            )}

            {canAdd && (
                <TaskLinkDialog
                    taskId={taskId}
                    taskSlug={taskSlug}
                    links={links}
                    open={adding}
                    onClose={() => setAdding(false)}
                    onLinked={reload}
                />
            )}
        </section>
    );
}

function TaskLinkRow({
    link,
    removing,
    disabled,
    onRemove,
}: {
    link: TaskLink;
    removing: boolean;
    disabled: boolean;
    onRemove: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage.links');
    const tStatus = useTranslations('dashboard.tasksPage.status');
    const { slug, title, status } = link.task;
    const isDone = status === 'done';
    const StatusIcon = isDone ? CheckCircle2 : Circle;
    const RemoveIcon = removing ? Loader2 : X;

    return (
        <li
            className="flex items-center gap-2 rounded-md border border-border/40 dark:border-border-dark/40 px-2.5 py-1.5"
            data-testid="task-link-row"
        >
            <StatusIcon
                className={cn('h-3.5 w-3.5 shrink-0', isDone ? 'text-success' : 'text-text-muted')}
                aria-hidden
            />
            <span className="shrink-0 font-mono text-[11px] text-text-muted dark:text-text-muted-dark">
                {slug}
            </span>
            <Link
                dir="auto"
                href={ROUTES.DASHBOARD_TASK(link.task.id)}
                className="line-clamp-2 min-w-0 flex-1 break-words text-xs text-text dark:text-text-dark hover:underline sm:line-clamp-1"
            >
                {title}
            </Link>
            <span className="shrink-0 text-[10px] uppercase tracking-wide text-text-muted">
                {tStatus(status)}
            </span>
            {link.canRemove && (
                <button
                    type="button"
                    disabled={disabled}
                    onClick={onRemove}
                    aria-label={t('remove', { slug })}
                    title={t('remove', { slug })}
                    className="shrink-0 rounded p-1 text-text-muted transition-colors hover:text-danger disabled:opacity-50"
                >
                    <RemoveIcon
                        className={cn('h-3.5 w-3.5', removing && 'animate-spin')}
                        aria-hidden
                    />
                </button>
            )}
        </li>
    );
}
