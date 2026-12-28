import type { ActionCategory, SafetyRailId } from '@ever-works/contracts';

/** The refusal log keeps ninety days, so that is the widest period to choose. */
export const REFUSAL_PERIODS = [7, 30, 90] as const;
export type RefusalPeriod = (typeof REFUSAL_PERIODS)[number];

export interface RefusalFilters {
    days: RefusalPeriod;
    railId: SafetyRailId | null;
    category: ActionCategory | null;
    agentId: string | null;
}

export const DEFAULT_REFUSAL_FILTERS: RefusalFilters = {
    days: 30,
    railId: null,
    category: null,
    agentId: null,
};
