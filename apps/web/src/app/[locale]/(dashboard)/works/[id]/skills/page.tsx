import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { isAppWorkKind, isRepositoryWorkKind } from '@ever-works/contracts';
import { WorkSkillsClient } from '@/components/works/detail/skills/WorkSkillsClient';
import { workAPI } from '@/lib/api';
import { loadErrorText } from '@/lib/api/load-error-text';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { loadWorkSkills, type WorkSkills } from '@/lib/api/work-skills';
import { isOwner } from '@/lib/permissions';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('metadata.pages');
    return { title: t('skills') };
}

type Params = { params: Promise<{ id: string }> };

export default async function WorkSkillsPage({ params }: Params) {
    const { id } = await params;

    let work;
    try {
        const answer = await workAPI.get(id);
        work = answer.work;
    } catch (error) {
        notFoundOrThrow(error);
    }

    // The API lets only the owner of a Work attach Skills to it.
    if (!isOwner(work.userRole)) {
        notFound();
    }

    let skills: WorkSkills | null = null;
    let loadError: string | null = null;
    try {
        skills = await loadWorkSkills(id);
    } catch (error) {
        loadError = await loadErrorText(error);
    }

    const hasGeneration = !isRepositoryWorkKind(work.kind) && !isAppWorkKind(work.kind);

    return (
        <WorkSkillsClient
            workId={id}
            hasGeneration={hasGeneration}
            initialSkills={skills}
            initialError={loadError}
        />
    );
}
