'use server';

import { workAPI } from '@/lib/api/work';
import type { StartedWork } from '@/components/onboarding/generation-console';

/** A start is looked for right after it was sent, so its Work is among the newest. */
const NEWEST_WORKS = 10;

/** The Work that this start has made, once its generation has begun. `null` until then. */
export async function findStartedWorkAction(correlationId: string): Promise<StartedWork | null> {
    try {
        const { works } = await workAPI.getAll({ limit: NEWEST_WORKS });
        const work = works.find((candidate) => candidate.lastDeployCorrelationId === correlationId);
        if (!work?.generateStatus) return null;
        return { id: work.id, slug: work.slug, name: work.name };
    } catch (error) {
        console.error('Failed to look for the Work of a start without an answer:', error);
        return null;
    }
}
