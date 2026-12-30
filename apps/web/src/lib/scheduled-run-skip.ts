import type { ScheduledRunSkipReason } from '@/lib/api/types-only';

/** The texts of `dashboard.workDetail.schedule.notStarted`. */
const TEXT_KEYS = {
    work_paused: 'workPaused',
    plan: 'plan',
    account_cap: 'accountCap',
} as const satisfies Record<ScheduledRunSkipReason, string>;

/** `other` stands for a reason a newer API knows and this page does not. */
export function notStartedTextKey(reason: ScheduledRunSkipReason | null | undefined) {
    if (!reason || !Object.hasOwn(TEXT_KEYS, reason)) return 'other';
    return TEXT_KEYS[reason];
}
