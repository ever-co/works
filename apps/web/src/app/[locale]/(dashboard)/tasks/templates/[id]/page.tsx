import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { WorkflowTemplateForm } from '@/components/tasks/workflow-editor/WorkflowTemplateForm';
import { taskTemplatesAPI } from '@/lib/api/task-templates';
import { readWorkflowEditorAgents } from '@/lib/tasks/workflow-editor-agents';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.workflowEditor');
    return { title: t('editTitle') };
}

export default async function EditWorkflowTemplatePage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = await params;
    const [template, editorAgents] = await Promise.all([
        taskTemplatesAPI.get(id),
        readWorkflowEditorAgents(),
    ]);
    if (!template) notFound();

    return <WorkflowTemplateForm template={template} {...editorAgents} />;
}
