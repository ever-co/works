import type { Mission } from '@/lib/api/missions';

type StoredGuardrails = Mission['guardrailsOverride'];

/** The two guardrails the runs of a Mission follow. */
export interface MissionGuardrails {
    needsApproval: boolean;
    /** `null` is no limit. The API reads a stored zero that way too. */
    runBudgetCents: number | null;
}

/** The most the API takes. */
export const MAX_RUN_BUDGET_CENTS = 1_000_000;

const APPROVAL_KEY = 'requireApprovalBeforeCreate';
const RUN_BUDGET_KEY = 'maxBudgetCentsPerRun';

function readRunBudget(stored: unknown): number | null {
    const isLimit = typeof stored === 'number' && stored > 0;
    if (!isLimit) return null;
    return stored;
}

export function readMissionGuardrails(stored: StoredGuardrails): MissionGuardrails {
    return {
        needsApproval: stored?.[APPROVAL_KEY] === true,
        runBudgetCents: readRunBudget(stored?.[RUN_BUDGET_KEY]),
    };
}

/** What a template or the API stored besides the two: kept as it is, though no run reads it. */
export function otherGuardrails(stored: StoredGuardrails): Record<string, unknown> {
    const others = { ...stored };
    delete others[APPROVAL_KEY];
    delete others[RUN_BUDGET_KEY];
    return others;
}

/** The whole value the API stores: it replaces the old one, so the other guardrails go along. */
export function guardrailsToStore(
    stored: StoredGuardrails,
    wanted: MissionGuardrails,
): StoredGuardrails {
    const next = otherGuardrails(stored);
    if (wanted.needsApproval) next[APPROVAL_KEY] = true;
    if (wanted.runBudgetCents !== null) next[RUN_BUDGET_KEY] = wanted.runBudgetCents;
    const isEmpty = Object.keys(next).length === 0;
    if (isEmpty) return null;
    return next;
}
