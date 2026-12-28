import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ListChecks } from 'lucide-react';
import { TextArrow } from '@/components/ui/text-arrow';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { listAstTemplates } from '@/lib/api/agent-templates';
import { AstTemplatesBrowser } from '@/components/templates/AstTemplatesBrowser';
// Tasks upgrades — the user's own workflow templates (parent + steps),
// which is what actually instantiates a task tree. The catalog below
// stays: it browses single-Task shapes, a different thing.
import { taskTemplatesAPI } from '@/lib/api/task-templates';
import type { TaskTemplateRow } from '@/lib/api/task-templates.shared';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { TaskWorkflowTemplatesList } from '@/components/tasks/TaskWorkflowTemplatesList';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.tasksPage.templatesPage');
    return { title: t('title') };
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 18.6 (scaffold).
 *
 * Templates browser for Tasks. Catalog is currently the
 * hand-curated fallback; switches to the unified Workshop
 * Templates catalog (ADR-010) when that surface lands.
 */
export default async function TaskTemplatesPage() {
    const t = await getTranslations('dashboard.tasksPage');
    const [entries, workflowResult, stepAgents] = await Promise.all([
        listAstTemplates('task'),
        // Best-effort: the workflow list seeds the default template on a
        // user's first call, but a failure here must not take the whole
        // catalog page down.
        taskTemplatesAPI
            .list()
            .then((res) => ({ rows: res.data ?? ([] as TaskTemplateRow[]), error: null }))
            .catch((err: unknown) => ({
                rows: [] as TaskTemplateRow[],
                error: readableErrorMessage(err, t('newDialog.templatesLoadError')),
            })),
        // Without it the list still shows the workflows and their steps.
        taskTemplatesAPI
            .stepAgents()
            .then((res) => res.data)
            .catch(() => null),
    ]);
    return (
        <div className="w-full space-y-5">
            <Link href={ROUTES.DASHBOARD_TASKS} className="text-xs text-text-muted hover:text-text">
                <span aria-hidden>
                    <TextArrow to="back" />
                </span>{' '}
                {t('title')}
            </Link>
            <div className="flex items-start gap-3">
                <div className="shrink-0 w-9 h-9 rounded-lg bg-warning/10 border border-warning/20 flex items-center justify-center">
                    <ListChecks className="w-4 h-4 text-warning" />
                </div>
                <div>
                    <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                        {t('templatesPage.title')}
                    </h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-1 max-w-2xl">
                        {t('templatesPage.description')}
                    </p>
                </div>
            </div>
            <TaskWorkflowTemplatesList
                templates={workflowResult.rows}
                error={workflowResult.error}
                stepAgents={stepAgents}
            />
            <AstTemplatesBrowser entity="task" entries={entries} />
        </div>
    );
}
