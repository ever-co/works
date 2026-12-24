'use server';

import { workAPI } from '@/lib/api/work';
import type { StartedWork } from '@/components/onboarding/generation-console';

/** The person's own Work with this address, or null while there is none. */
export async function findStartedWorkAction(slug: string): Promise<StartedWork | null> {
    const { works } = await workAPI.getAll({ search: slug, limit: 5 });
    const work = works.find((candidate) => candidate.slug === slug);
    if (!work) return null;
    return { id: work.id, slug: work.slug, name: work.name };
}
