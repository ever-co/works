import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { skillsAPI, type SkillBinding, type SkillFile } from '@/lib/api/skills';
import { SkillDetailClient } from '@/components/skills/SkillDetailClient';

export async function generateMetadata({
    params,
}: {
    params: Promise<{ id: string }>;
}): Promise<Metadata> {
    const { id } = await params;
    const skill = await skillsAPI.get(id).catch(() => null);
    if (skill) return { title: skill.title };

    const t = await getTranslations('dashboard.skillsPage');
    return { title: t('skillTitle') };
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 9.4. `/skills/[id]` detail
 * page. Server-fetches the Skill + its bindings in parallel.
 * Cross-user 404 cascades via skillsAPI.get returning null.
 *
 * v1 ships a 2-section layout (Body + Bindings) instead of a tab
 * strip — the page is short enough that a vertical scroll is
 * clearer than tabs. Tiptap body editor lands once the shared
 * KbEditor toolbar is extracted; the body uses a Write/Preview
 * markdown textarea with the same 800ms autosave + secret/size
 * error banner pattern as the Agent Instructions editor.
 */
export default async function SkillDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const [skill, bindings, files] = await Promise.all([
        skillsAPI.get(id),
        skillsAPI.listBindings(id).catch(() => [] as SkillBinding[]),
        skillsAPI.listFiles(id).catch(() => [] as SkillFile[]),
    ]);
    if (!skill) notFound();

    const draftedFrom = skill.reviewState === 'proposed' ? skill.capturedFromRunId : null;
    const captureStatus = draftedFrom ? await skillsAPI.captureStatus(draftedFrom) : null;

    return (
        <SkillDetailClient
            skill={skill}
            initialBindings={bindings}
            initialFiles={files}
            captureStatus={captureStatus}
        />
    );
}
