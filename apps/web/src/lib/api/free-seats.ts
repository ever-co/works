import 'server-only';
import { billingAPI } from './billing';
import { subscriptionsAPI } from './credits';

/**
 * How many more people or Agents the plan has room for, counted by the API for
 * whoever pays for it. `null` when there is no such number to show: the plan
 * has no limit, the installation sells no plans and so refuses nobody, or the
 * API did not answer.
 */
export async function getFreeSeats(): Promise<number | null> {
    const [plan, seats] = await Promise.all([
        subscriptionsAPI.currentPlan().catch(() => null),
        billingAPI.seats().catch(() => null),
    ]);
    if (!plan?.enabled) return null;
    return seats?.available ?? null;
}
