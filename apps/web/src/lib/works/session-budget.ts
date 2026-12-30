import { itemsGeneratorAPI } from '@/lib/api';
import type { Work } from '@/lib/api/types-only';
import type { ProvidersDto } from '@ever-works/contracts/api';
import { workSupportsSourceSync } from './work-settings-update.shared';

/** The field in which a pipeline takes the most that one of its sessions may cost. */
const BUDGET_FIELD = 'per_session_budget_usd';

/** A scheduled run starts from the settings of the last generation. */
function getLastSettings(work: Work) {
    const { sourceRepository } = work;
    // A Work that follows a source only copies it: no pipeline runs.
    const followsSource = sourceRepository && workSupportsSourceSync(work, sourceRepository.type);
    if (followsSource) return undefined;
    return work.configCache?.metadata?.last_request_data;
}

/**
 * The most that one session of the next scheduled run may cost, in US dollars. Null when no budget
 * is stored, or when the pipeline of that run knows none.
 */
export async function getScheduledSessionBudget(
    work: Work,
    overrides?: ProvidersDto | null,
): Promise<number | null> {
    const settings = getLastSettings(work);
    const budget = settings?.pluginConfig?.[BUDGET_FIELD];
    const limitsSessions = typeof budget === 'number' && budget > 0;
    if (!limitsSessions) return null;

    const pipelineId = overrides?.pipeline ?? settings?.providers?.pipeline;
    const schema = await itemsGeneratorAPI.getFormSchema(work.id, pipelineId).catch(() => null);
    const field = schema?.pluginFields.find(({ name }) => name === BUDGET_FIELD);
    if (!field) return null;

    const highest = field.validation?.max ?? budget;
    return Math.min(budget, highest);
}
