import { HELD_ACTION_CHANGED_CODE } from '@ever-works/contracts';
import type { InboxReplyOutcome } from './inbox.shared';
import { ApiResponseError } from './server-api';

/** `staleReason`: what changed since. Sent back as `confirmedChange`, it approves all the same. */
interface HeldActionChanged {
    ok: false;
    staleReason: string;
}

export type HeldActionApproval = { ok: true } | HeldActionChanged;

export type HeldActionReply = { ok: true; outcome: InboxReplyOutcome } | HeldActionChanged;

/** What changed since the action was stopped, when that is why the approval was refused. */
export function heldActionChangeIn(error: unknown): string | null {
    if (!(error instanceof ApiResponseError)) return null;
    const isChanged = error.code === HELD_ACTION_CHANGED_CODE;
    const { staleReason } = error.details ?? {};
    return isChanged && typeof staleReason === 'string' ? staleReason : null;
}
