'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, GitBranch, Pencil, Plus, ShieldCheck, Trash2, Workflow } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link, useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import type {
    TaskTemplateRow,
    TaskTemplateStepAgent,
    TaskTemplateStepAgents,
    TaskTemplateStepRow,
} from '@/lib/api/task-templates.shared';
import { deleteTaskTemplateAction } from '@/app/actions/task-templates';
import { readableErrorMessage } from '@/lib/readable-error-message';

/**
 * Tasks upgrades — the user's own workflow Task Templates on
 * `/tasks/templates`, above the hand-curated catalog cards.
 *
 * These are the templates that actually expand into a task tree
 * (parent + one sub-task per step, dependencies as blockers): the
 * catalog below them is still the single-Task shape browser, so both
 * live on the page rather than one replacing the other.
 */
export function TaskWorkflowTemplatesList({
    templates,
    error = null,
    stepAgents = null,
}: {
    templates: TaskTemplateRow[];
    error?: string | null;
    /** Who does which step when a workflow starts now. `null` = it could not be read. */
    stepAgents?: readonly TaskTemplateStepAgents[] | null;
}) {
    const t = useTranslations('dashboard.tasksPage.templates');
    const tEditor = useTranslations('dashboard.workflowEditor');
    const router = useRouter();
    const [pendingId, setPendingId] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const [actionError, setActionError] = useState<string | null>(null);

    const handleDelete = (template: TaskTemplateRow) => {
        if (!confirm(t('deleteConfirm', { name: template.name }))) return;
        setActionError(null);
        setPendingId(template.id);
        startTransition(() => {
            void (async () => {
                try {
                    await deleteTaskTemplateAction(template.id);
                    router.refresh();
                } catch (err) {
                    setActionError(readableErrorMessage(err, t('deleteError')));
                } finally {
                    setPendingId(null);
                }
            })();
        });
    };

    return (
        <section className="space-y-3" data-testid="task-workflow-templates">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                    <Workflow className="w-4 h-4 text-text-muted" />
                    {t('workflowsSection')}
                </h2>
                <div className="flex flex-wrap items-center gap-3">
                    <Link
                        href={ROUTES.DASHBOARD_TASK_NEW}
                        className="text-xs text-primary hover:underline"
                    >
                        {t('useInNewTask')}
                    </Link>
                    <Button size="sm" href={ROUTES.DASHBOARD_TASK_TEMPLATE_NEW} className="gap-1.5">
                        <Plus className="w-3.5 h-3.5" aria-hidden />
                        {tEditor('newWorkflow')}
                    </Button>
                </div>
            </div>

            {(error || actionError) && (
                <p className="text-xs text-danger" role="alert">
                    {error ?? actionError}
                </p>
            )}

            {templates.length === 0 ? (
                <p className="text-xs text-text-muted">{t('workflowsEmpty')}</p>
            ) : (
                <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {templates.map((template) => (
                        <li
                            key={template.id}
                            data-testid="task-workflow-template-row"
                            className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-4 space-y-2"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <h3
                                        dir="auto"
                                        className="text-sm font-medium text-text dark:text-text-dark line-clamp-3 wrap-anywhere"
                                    >
                                        {template.name}
                                    </h3>
                                    <p className="text-[11px] font-mono text-text-muted">
                                        {t('stepCount', { count: template.steps.length })}
                                    </p>
                                </div>
                                <div className="flex shrink-0 items-center">
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        href={ROUTES.DASHBOARD_TASK_TEMPLATE(template.id)}
                                    >
                                        <Pencil className="w-3.5 h-3.5" aria-hidden />
                                        {tEditor('edit')}
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        className="text-danger"
                                        disabled={pending && pendingId === template.id}
                                        onClick={() => handleDelete(template)}
                                        aria-label={t('delete')}
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                </div>
                            </div>
                            {template.description && (
                                <p
                                    dir="auto"
                                    className="text-xs text-text-secondary dark:text-text-secondary-dark line-clamp-3"
                                >
                                    {template.description}
                                </p>
                            )}
                            <ol className="list-decimal ps-4 space-y-0.5">
                                {template.steps.map((step) => (
                                    <li
                                        key={step.id}
                                        className="text-[11px] text-text-muted dark:text-text-muted-dark"
                                    >
                                        {step.title}
                                        {step.requiresApproval && (
                                            <ShieldCheck
                                                className="inline-block w-3 h-3 ms-1 text-warning align-text-bottom"
                                                aria-label={t('requiresApproval')}
                                            />
                                        )}
                                        <StepAgent
                                            step={step}
                                            shown={shownStepOf(stepAgents, step)}
                                        />
                                    </li>
                                ))}
                            </ol>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function shownStepOf(
    stepAgents: readonly TaskTemplateStepAgents[] | null,
    step: TaskTemplateStepRow,
): TaskTemplateStepAgent | null {
    const template = stepAgents?.find((row) => row.templateId === step.templateId);
    return template?.steps.find((row) => row.position === step.position) ?? null;
}

/** Who does the step, or for which ready-made Agent it is written while nobody does. */
function StepAgent({
    step,
    shown,
}: {
    step: TaskTemplateStepRow;
    shown: TaskTemplateStepAgent | null;
}) {
    const t = useTranslations('dashboard.tasksPage.stepAgents');
    if (shown?.agent) {
        return (
            <span className="ms-1.5 text-[10px] text-text-secondary dark:text-text-secondary-dark">
                <Bot className="inline-block w-3 h-3 me-0.5 align-text-bottom" aria-hidden />
                <span dir="auto">{shown.agent.name}</span>
            </span>
        );
    }
    return (
        <>
            {step.agentTemplateSlug && (
                <span className="ms-1.5 font-mono text-[10px] text-text-muted">
                    <GitBranch
                        className="inline-block w-3 h-3 me-0.5 align-text-bottom"
                        aria-hidden
                    />
                    {shown?.readyMade?.name ?? step.agentTemplateSlug}
                </span>
            )}
            {shown && <span className="ms-1.5 text-[10px] italic">{t('nobody')}</span>}
        </>
    );
}
