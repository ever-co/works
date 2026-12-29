import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { WorkflowTemplateForm } from '@/components/tasks/workflow-editor/WorkflowTemplateForm';
import { readWorkflowEditorAgents } from '@/lib/tasks/workflow-editor-agents';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.workflowEditor');
    return { title: t('newTitle') };
}

export default async function NewWorkflowTemplatePage() {
    const editorAgents = await readWorkflowEditorAgents();
    return <WorkflowTemplateForm {...editorAgents} />;
}
