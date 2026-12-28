import type { Ora } from 'ora';
import {
    GenerateStatusType,
    getDynamicStepProgress,
    getDynamicStepText,
    getItemsProcessedText,
    type Work,
} from '@ever-works/cli-shared';
import { getApiService } from '../../services/api.service';
import { wait } from '../../utils/wait';

const POLL_INTERVAL = 5000;
const MAX_WAIT = 30 * 60 * 1000;

export type GenerationOutcome = 'generated' | 'failed' | 'cancelled' | 'idle' | 'timeout';

export interface GenerationEnd {
    work: Work;
    outcome: GenerationOutcome;
}

/** How a generation ended, `idle` when none was ever started, null while one is running. */
function outcomeOf(work: Work): GenerationOutcome | null {
    switch (work.generateStatus?.status) {
        case GenerateStatusType.GENERATING:
            return null;
        case GenerateStatusType.GENERATED:
            return 'generated';
        case GenerateStatusType.ERROR:
            return 'failed';
        case GenerateStatusType.CANCELLED:
            return 'cancelled';
        default:
            return 'idle';
    }
}

function progressText(work: Work, startedAt: number): string {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const time = `[${Math.floor(elapsed / 60)}m ${elapsed % 60}s]`;
    const status = work.generateStatus;
    const hasStep = Boolean(status?.step || status?.stepName);
    if (!status || !hasStep) {
        return `Generating ${time}...`;
    }

    const items = getItemsProcessedText(status);
    let itemsSuffix = '';
    if (items) {
        itemsSuffix = ` (${items})`;
    }
    const step = `${getDynamicStepText(status)}${itemsSuffix}`;
    return `Generating ${time}: ${step} - ${getDynamicStepProgress(status)}%`;
}

/** Waits until no generation is running, at most 30 minutes. */
export async function followGeneration(workId: string, spinner: Ora): Promise<GenerationEnd> {
    const startedAt = Date.now();
    while (true) {
        const { work } = await getApiService().getWork(workId);
        const outcome = outcomeOf(work);
        if (outcome) {
            return { work, outcome };
        }
        if (Date.now() - startedAt > MAX_WAIT) {
            return { work, outcome: 'timeout' };
        }
        spinner.text = progressText(work, startedAt);
        await wait(POLL_INTERVAL);
    }
}
