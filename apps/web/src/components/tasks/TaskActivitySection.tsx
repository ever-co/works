'use client';

import { History } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { useActivityTypeLabel } from '@/components/activity-log/ActivityTypeBadge';
import { useTaskActivityText } from '@/components/activity-log/use-task-activity-text';
import { ROUTES } from '@/lib/constants';
import type { TaskActivityActor, TaskActivityRow } from '@/lib/api/tasks';

/**
 * Tasks upgrades — the per-Task activity feed.
 *
 * Rows come from `GET /api/tasks/:id/activity`, which filters the
 * activity log to the rows the task-domain writers stamp with
 * `details.resourceType='task'` + `details.resourceId=<taskId>`. This
 * is the audit trail (created / updated / transitioned / scheduled /
 * instantiated-from-template), NOT the chat thread and NOT the run
 * history — the runs get their own section, linked from the header.
 * Everybody who may open the Task sees what everybody did, by name.
 *
 * Read-only and server-hydrated: no client fetch, no polling.
 */
export function TaskActivitySection({
    rows,
    total = rows.length,
    error = null,
}: {
    rows: TaskActivityRow[];
    total?: number;
    error?: string | null;
}) {
    const t = useTranslations('dashboard.tasksPage.activity');
    const dateTimeText = useDateTimeText();
    const rowText = useTaskActivityText();

    return (
        <section
            className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5"
            data-testid="task-activity-section"
        >
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                    <History className="w-4 h-4 text-text-muted" />
                    {t('section')}
                </h2>
                <Link
                    href={ROUTES.DASHBOARD_AGENTS_ACTIVITY}
                    className="text-[11px] text-text-muted hover:text-text dark:hover:text-text-dark"
                    data-testid="task-activity-open-agent-activity"
                >
                    {t('viewRuns')}
                </Link>
            </div>

            {error && (
                <p className="text-xs text-danger mb-3" role="alert">
                    {error}
                </p>
            )}

            {rows.length === 0 ? (
                <p className="text-xs text-text-muted">{t('empty')}</p>
            ) : (
                <ul className="space-y-2" data-testid="task-activity-list">
                    {rows.map((row) => (
                        <li
                            key={row.id}
                            data-testid="task-activity-row"
                            className="flex items-start justify-between gap-3 border-b border-border/40 dark:border-border-dark/40 pb-2 last:border-b-0 last:pb-0"
                        >
                            <div className="min-w-0">
                                <p className="text-xs text-text dark:text-text-dark break-words">
                                    {rowText(row) ?? row.summary}
                                </p>
                                <RowOrigin actor={row.actor} actionType={row.actionType} />
                            </div>
                            <time
                                className="shrink-0 text-[10px] text-text-muted"
                                dateTime={row.createdAt}
                            >
                                {dateTimeText(row.createdAt)}
                            </time>
                        </li>
                    ))}
                </ul>
            )}

            {total > rows.length && (
                <p className="mt-3 text-[10px] text-text-muted">
                    {t('truncated', { shown: rows.length, total })}
                </p>
            )}
        </section>
    );
}

/** Who did it, and what kind of row it is. */
function RowOrigin({
    actor,
    actionType,
}: {
    actor?: TaskActivityActor | null;
    actionType: string;
}) {
    const typeLabel = useActivityTypeLabel();
    const actorText = useActorText();
    const who = actorText(actor);

    return (
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-[10px] text-text-muted">
            {who && (
                <span className="min-w-0 break-words font-medium" data-testid="task-activity-actor">
                    {who}
                </span>
            )}
            <span className="font-mono uppercase tracking-wide">{typeLabel(actionType)}</span>
        </p>
    );
}

function useActorText(): (actor: TaskActivityActor | null | undefined) => string | null {
    const t = useTranslations('dashboard.tasksPage.activity.actor');

    return (actor) => {
        if (!actor) {
            return null;
        }
        if (actor.name) {
            return actor.name;
        }
        if (actor.kind === 'agent') {
            return t('agent');
        }
        if (actor.kind === 'user') {
            return t('unnamed');
        }
        if (actor.kind === 'system') {
            return t('platform');
        }
        return null;
    };
}
