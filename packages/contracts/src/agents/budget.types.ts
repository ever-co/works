/**
 * Per-Agent spending cap (`agent_budgets.capCents`), shared by the API
 * validator, the service-side check and the Budgets tab input.
 */

/** Largest cap the `capCents` column holds: a signed 32-bit `int` on every supported database. */
export const AGENT_BUDGET_CAP_CENTS_MAX = 2_147_483_647;
