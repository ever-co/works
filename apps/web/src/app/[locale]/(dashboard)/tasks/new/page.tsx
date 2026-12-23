import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NewTaskForm } from '@/components/tasks/NewTaskForm';
import { createTaskAction } from '@/app/actions/tasks';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.tasksPage.list');
    return { title: t('newTask') };
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 12.7. Simple create form.
 * Scope picker (Mission / Idea / Work) lands in a follow-up tick.
 */
export default function NewTaskPage() {
    return <NewTaskForm createTask={createTaskAction} />;
}
