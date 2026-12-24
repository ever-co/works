import { GenerateStatusType } from '../entities/types';
import type { Work } from '../entities/work.entity';

/** How often a start that still prepares its run says that it is alive. */
export const GENERATION_START_RENEWAL_MS = 30_000;

/** A start that has been silent for this long belongs to a server that stopped. */
export const GENERATION_START_LEASE_MS = 2 * 60_000;

type GenerationState = Pick<Work, 'generateStatus' | 'generationProgressedAt'>;

function isStartLost({ generateStatus, generationProgressedAt }: GenerationState): boolean {
    if (!generateStatus?.preparing || !generationProgressedAt) {
        return false;
    }
    return generationProgressedAt.getTime() < Date.now() - GENERATION_START_LEASE_MS;
}

/** Whether a run holds the work. A start whose server stopped no longer does. */
export function isGenerating(work: GenerationState): boolean {
    if (work.generateStatus?.status !== GenerateStatusType.GENERATING) {
        return false;
    }
    return !isStartLost(work);
}
