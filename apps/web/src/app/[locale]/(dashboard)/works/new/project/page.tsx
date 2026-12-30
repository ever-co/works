import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { getAuthFromCookie } from '@/lib/auth';
import { isProjectWorksEnabled } from '@/lib/feature-flags/project-works';
import ProjectFormClient from './project-form-client';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.workCreation.project');
    return { title: t('title') };
}

/**
 * "Create a project": a Work with Tasks, Goals and a team. Its own page, like the campaign beside
 * it: none of the repository and deploy choices on `/works/new` apply. Where the installation has
 * Projects off, there is no such page.
 */
export default async function NewProjectPage() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect('/login');
    }

    const isEnabled = await isProjectWorksEnabled();
    if (!isEnabled) {
        notFound();
    }

    return <ProjectFormClient />;
}
