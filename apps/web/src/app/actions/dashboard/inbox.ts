'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
    inboxAPI,
    type InboxDecisionListResult,
    type InboxDecisionNarrowing,
    type ListInboxDecisionsInput,
    type ReplyInboxInput,
} from '@/lib/api/inbox';
import type {
    InboxDecisionArchivePreview,
    InboxDecisionArchiveResult,
    InboxDecisionCounts,
    InboxItem,
    InboxReplyOutcome,
    InboxUndoRefusalReason,
    InboxUndoResult,
} from '@/lib/api/inbox.shared';
import { heldActionChangeIn, type HeldActionReply } from '@/lib/api/held-action-change';
import { ApiResponseError } from '@/lib/api/server-api';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/**
 * Inbox (operator message center) — server actions behind the `/inbox`
 * UI and the sidebar badge.
 *
 * Every action forwards to the JWT-protected `/api/inbox`, which is
 * owner-scoped down in the repository; the auth check here is
 * defense-in-depth so an unauthenticated caller is rejected before a
 * request is issued, matching `agent-approvals.ts`.
 */

async function requireInboxAuth() {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }
}

const INBOX_PATH = '/[locale]/(dashboard)/inbox';
/** Home carries the approval block — an approval answered here must leave it too. */
const HOME_PATH = '/[locale]/(dashboard)/(home)';

function revalidateInbox() {
    revalidatePath(INBOX_PATH, 'page');
}

export async function replyToInboxItemAction(
    id: string,
    input: ReplyInboxInput,
): Promise<InboxReplyOutcome> {
    await requireInboxAuth();
    const outcome = await inboxAPI.reply(id, input);
    revalidateInbox();
    revalidatePath(HOME_PATH, 'page');
    return outcome;
}

/**
 * Answers a decision about an action its safety level had stopped. When something changed since,
 * nothing is decided and the answer names the change, for the person to look at and confirm.
 */
export async function replyToHeldActionAction(
    id: string,
    input: ReplyInboxInput,
): Promise<HeldActionReply> {
    try {
        return { ok: true, outcome: await replyToInboxItemAction(id, input) };
    } catch (error) {
        const staleReason = heldActionChangeIn(error);
        if (!staleReason) throw error;
        return { ok: false, staleReason };
    }
}

/** Take back an answer. A refusal comes back with its reason, never as a thrown error. */
export async function undoInboxAnswerAction(id: string): Promise<InboxUndoResult> {
    await requireInboxAuth();
    try {
        const outcome = await inboxAPI.undo(id);
        revalidateInbox();
        revalidatePath(HOME_PATH, 'page');
        return { ok: true, outcome };
    } catch (error) {
        return undoRefusal(error);
    }
}

const UNDO_REFUSALS: readonly unknown[] = [
    'window',
    'acted',
    'not-undoable',
] satisfies InboxUndoRefusalReason[];

function isUndoRefusal(reason: unknown): reason is InboxUndoRefusalReason {
    return UNDO_REFUSALS.includes(reason);
}

function undoRefusal(error: unknown): InboxUndoResult {
    if (!(error instanceof ApiResponseError)) return { ok: false, reason: null, runId: null };
    if (error.statusCode === 404) return { ok: false, reason: 'not-undoable', runId: null };

    const { reason, runId } = error.details ?? {};
    return {
        ok: false,
        reason: isUndoRefusal(reason) ? reason : null,
        runId: typeof runId === 'string' ? runId : null,
    };
}

export async function setInboxItemReadAction(id: string, unread: boolean): Promise<InboxItem> {
    await requireInboxAuth();
    const item = await inboxAPI.setRead(id, unread);
    revalidateInbox();
    return item;
}

export async function setInboxItemArchivedAction(
    id: string,
    archived: boolean,
): Promise<InboxItem> {
    await requireInboxAuth();
    const item = await inboxAPI.setArchived(id, archived);
    revalidateInbox();
    revalidatePath(HOME_PATH, 'page');
    return item;
}

export async function deleteInboxItemAction(id: string): Promise<{ deleted: true }> {
    await requireInboxAuth();
    await inboxAPI.remove(id);
    revalidateInbox();
    return { deleted: true };
}

/**
 * Sidebar badge poll. Returns `null` rather than throwing when the API
 * is unhappy — a flaky count must not blank the sidebar or spam the
 * console every 30 seconds.
 */
export async function getInboxUnreadCountAction(): Promise<number | null> {
    const user = await getAuthFromCookie();
    if (!user) return null;
    try {
        return await inboxAPI.unreadCount();
    } catch {
        return null;
    }
}

/**
 * My Decisions — the next page of the decision view ("Load more"). Throws
 * on an API failure so the caller can say so; an empty page is a real
 * answer, never a stand-in for an error.
 */
export async function listInboxDecisionsAction(
    input: ListInboxDecisionsInput,
): Promise<InboxDecisionListResult> {
    await requireInboxAuth();
    return inboxAPI.listDecisions(input);
}

/**
 * My Decisions header refresh. `null` rather than a throw when the API is
 * unhappy — the header then keeps the counts it has instead of showing a
 * "0 open" that would read as "nothing needs you".
 */
export async function getInboxDecisionCountsAction(): Promise<InboxDecisionCounts | null> {
    const user = await getAuthFromCookie();
    if (!user) return null;
    try {
        return await inboxAPI.decisionCounts();
    } catch {
        return null;
    }
}

/**
 * My Decisions — what "Archive all" would archive with these filters. Throws
 * on an API failure: the dialog must not offer to archive "0 decisions" when
 * it could not count them.
 */
export async function previewArchiveAllDecisionsAction(
    filters: InboxDecisionNarrowing,
): Promise<InboxDecisionArchivePreview> {
    await requireInboxAuth();
    return inboxAPI.previewArchiveAll(filters);
}

/** Archive exactly the decisions the person confirmed. Answers and restarts nothing. */
export async function archiveAllDecisionsAction(
    ids: string[],
): Promise<InboxDecisionArchiveResult> {
    await requireInboxAuth();
    const result = await inboxAPI.archiveDecisions(ids);
    revalidateInbox();
    revalidatePath(HOME_PATH, 'page');
    return result;
}
