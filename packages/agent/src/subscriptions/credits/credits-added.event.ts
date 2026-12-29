/**
 * Raised after a new positive entry in the credits ledger: a purchase, a plan
 * allowance, the daily credits, a correction. A write that is repeated with the
 * same key raises nothing.
 *
 * Leaf file with no runtime imports, so the Agents module can listen without
 * importing the subscriptions stack.
 */
export const CREDITS_ADDED_EVENT = 'credits.added' as const;

export interface CreditsAddedEvent {
    readonly userId: string;
}
