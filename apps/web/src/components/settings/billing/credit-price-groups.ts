import {
    CREDIT_PRICE_GROUPS,
    type CreditPriceEntry,
    type CreditPriceGroup,
} from '@ever-works/contracts';

/** A group this build has no name for yet is shown under `other`. */
export type PriceGroupName = CreditPriceGroup | 'other';

export interface PriceGroup {
    name: PriceGroupName;
    entries: CreditPriceEntry[];
}

/** The text of each kind of call this build knows, by its key on the price list. */
const CALL_TEXTS = {
    'search.query': 'calls.webSearch',
    'extractor.page': 'calls.pageContent',
    'screenshot.capture': 'calls.screenshot',
    'metrics.read': 'calls.metrics',
    'mcp.toolCall': 'calls.toolCall',
    'ai.managed': 'calls.managedModels',
} as const;

const UNIT_TEXTS = {
    query: 'per.query',
    page: 'per.page',
    capture: 'per.capture',
    call: 'per.call',
} as const;

export type CallText = (typeof CALL_TEXTS)[keyof typeof CALL_TEXTS];
export type UnitText = (typeof UNIT_TEXTS)[keyof typeof UNIT_TEXTS];

/** Null for a kind of call that is newer than this build: the page then shows its key. */
export function callTextOf(key: string): CallText | null {
    const isKnown = Object.hasOwn(CALL_TEXTS, key);
    if (!isKnown) {
        return null;
    }
    return CALL_TEXTS[key as keyof typeof CALL_TEXTS];
}

/** Null for a unit that is newer than this build: the page then shows its name. */
export function unitTextOf(unit: string): UnitText | null {
    const isKnown = Object.hasOwn(UNIT_TEXTS, unit);
    if (!isKnown) {
        return null;
    }
    return UNIT_TEXTS[unit as keyof typeof UNIT_TEXTS];
}

function groupNameOf(entry: CreditPriceEntry): PriceGroupName {
    const isKnown = CREDIT_PRICE_GROUPS.includes(entry.group);
    return isKnown ? entry.group : 'other';
}

/** The entries under their groups, in the order of the published list, without empty groups. */
export function groupPrices(entries: readonly CreditPriceEntry[]): PriceGroup[] {
    const names: PriceGroupName[] = [...CREDIT_PRICE_GROUPS, 'other'];
    return names
        .map((name) => ({
            name,
            entries: entries.filter((entry) => groupNameOf(entry) === name),
        }))
        .filter((group) => group.entries.length > 0);
}
