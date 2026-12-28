import { ListChecks, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import type { Task } from '@/lib/api/tasks';
import type { TaskScopeKey } from '@/lib/api/tasks.shared';
import type { WorkRunsSummary } from '@/lib/api/types-only';
import { SCOPED_TASKS_STEP } from '@/lib/shown-rows';
import { countTasks, type TaskCounts } from '@/lib/task-counts';
import { percentText } from '@/lib/utils/number-text';
import { ShowMoreRows } from '@/components/common/ShowMoreRows';
import { WorkRunsSummaryBadges } from '@/components/works/detail/WorkRunsSummaryBadges';
import { AddExistingTaskButton } from './AddExistingTaskButton';
import { TasksList } from './TasksList';

type SectionTranslator = ReturnType<typeof useTranslations<'dashboard.tasksPage.scopedSection'>>;

function openTasksSummary(t: SectionTranslator, openCount: number, totalCount: number): string {
    if (openCount > 0) {
        return t('openCount', { count: openCount });
    }
    if (totalCount === 0) {
        return t('noneYet');
    }
    return t('allComplete');
}

/**
 * Tasks feature — Phase 14.3-14.5.
 *
 * Embeds the global TasksList into a per-scope tab (Work / Mission /
 * Idea). Server callers pre-filter the Tasks by scope before
 * passing them; this component owns the section chrome + "New Task"
 * CTA (the New Task page is the same /tasks/new — the scope arg is
 * pre-filled via query param hint, wired in a follow-up sub-tick).
 */
export function TasksScopedSection({
    tasks,
    total = tasks.length,
    counts = countTasks(tasks),
    scopeLabel,
    scopeId,
    runsSummary = null,
    canFileTasks = true,
}: {
    tasks: Task[];
    /** Every Task of the scope, those not in `tasks` included. */
    total?: number;
    /** Of every Task of the scope; null when they could not be read. */
    counts?: TaskCounts | null;
    scopeLabel: 'Work' | 'Mission' | 'Idea';
    scopeId: string;
    /** Wave 4 M4 — per-Work AgentRun summary counts (Work scope only). */
    runsSummary?: WorkRunsSummary | null;
    /**
     * Whether the viewer may file Tasks on this scope. The Tasks API files a
     * Task only on a Work the caller OWNS (`TasksService.assertScopeReachable`),
     * so on a Work shared with them "Add existing" and "New task" could only
     * end in `400 Work … not found`; the Work page passes false then.
     */
    canFileTasks?: boolean;
}) {
    // Shared with `AddExistingTaskButton` next to it in the header: the
    // two CTAs sit side by side, so they have to speak the same language.
    const t = useTranslations('dashboard.tasksPage.scopedSection');
    const tTasks = useTranslations('dashboard.tasksPage');
    const locale = useLocale();
    const showsProgress = counts !== null && total > 0;
    const doneCount = counts?.done ?? 0;
    const progressPct = showsProgress ? Math.round((doneCount / total) * 100) : 0;
    const scopeParam: TaskScopeKey =
        scopeLabel === 'Work' ? 'workId' : scopeLabel === 'Mission' ? 'missionId' : 'ideaId';
    const scopeText = t(`scopes.${scopeParam}`);
    const subtitle = counts
        ? `${openTasksSummary(t, counts.open, total)} · ${scopeText}`
        : scopeText;
    const newTaskHref = `${ROUTES.DASHBOARD_TASK_NEW}?${scopeParam}=${encodeURIComponent(scopeId)}`;

    return (
        <div className="space-y-5">
            {/* ── Section header ───────────────────────────────────────────── */}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
                    <div className="shrink-0 w-9 h-9 rounded-lg bg-info/10 border border-info/20 flex items-center justify-center">
                        <ListChecks className="w-4 h-4 text-info" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="text-base font-semibold text-text dark:text-text-dark">
                                {tTasks('title')}
                            </h2>
                            {showsProgress && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-border dark:border-border-dark text-text-muted dark:text-text-muted-dark bg-surface-secondary dark:bg-surface-secondary-dark">
                                    {t.rich('doneOfTotal', {
                                        done: doneCount,
                                        total,
                                        pair: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
                                        strong: (chunks) => (
                                            <span className="text-success font-semibold">
                                                {chunks}
                                            </span>
                                        ),
                                    })}
                                </span>
                            )}
                            {/* Wave 4 M4 — per-Work fleet summary chips. */}
                            {runsSummary && <WorkRunsSummaryBadges summary={runsSummary} />}
                        </div>
                        <p className="text-xs text-text-secondary dark:text-text-secondary-dark mt-0.5">
                            {subtitle}
                        </p>
                    </div>
                </div>

                {/* Two on-ramps, because "create another one" is the wrong
                    default for an operator who already has a backlog: most of
                    what a scope wants was raised elsewhere long before the
                    scope existed. "Add existing" opens a picker of it. */}
                {canFileTasks && (
                    <div className="flex flex-wrap items-center gap-2">
                        <AddExistingTaskButton scopeKey={scopeParam} scopeId={scopeId} />
                        <Link
                            href={newTaskHref}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-button-primary dark:bg-button-primary-dark text-button-primary-foreground dark:text-button-primary-foreground-dark hover:bg-button-primary-hover dark:hover:bg-button-primary-hover-dark transition-colors whitespace-nowrap shrink-0"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            {t('newTask')}
                        </Link>
                    </div>
                )}
            </div>

            {/* ── Progress bar ─────────────────────────────────────────────── */}
            {showsProgress && (
                <div className="flex items-center gap-3 mt-6">
                    <div className="flex-1 h-0.5 bg-surface-secondary dark:bg-surface-secondary-dark rounded-full overflow-hidden">
                        <div
                            className="h-full bg-success rounded-full transition-all duration-500"
                            style={{ width: `${progressPct}%` }}
                        />
                    </div>
                    <span className="text-[11px] font-medium tabular-nums text-text-muted dark:text-text-muted-dark shrink-0">
                        {percentText(progressPct, locale)}
                    </span>
                </div>
            )}

            {/* ── Divider ──────────────────────────────────────────────────── */}
            <div className="border-t border-border/60 dark:border-border-dark/60" />

            {/* ── Tasks list ───────────────────────────────────────────────── */}
            {/* `scope` turns on the per-row detach — the inverse of the
                "Add existing" button above, and only meaningful here. */}
            <TasksList tasks={tasks} total={total} scope={{ key: scopeParam, id: scopeId }} />
            {tasks.length < total && (
                <ShowMoreRows
                    of="tasks"
                    loaded={tasks.length}
                    total={total}
                    step={SCOPED_TASKS_STEP}
                />
            )}
        </div>
    );
}
