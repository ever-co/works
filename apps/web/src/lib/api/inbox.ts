import 'server-only';
import { encodeAddressPart } from '../utils/address-part';
import { isNotThere } from './not-found-or-throw';
import { serverFetch, serverMutation } from './server-api';

/**
 * Inbox (operator message center) — server-only client for the
 * owner-scoped `/api/inbox` surface
 * (`apps/api/src/inbox/inbox.controller.ts`).
 *
 *   GET    /api/inbox                 my messages (?status= ?taskId=) + unread count
 *   GET    /api/inbox/unread-count    the sidebar badge
 *   GET    /api/inbox/decisions       My Decisions — the decision view (ranked, filtered)
 *   GET    /api/inbox/decisions/counts open + blocking decision counts
 *   GET    /api/inbox/decisions/archive-all what "Archive all" would archive
 *   POST   /api/inbox/decisions/archive-all archive the confirmed decisions
 *   GET    /api/inbox/:id             one message
 *   POST   /api/inbox/:id/reply       answer it (routed per kind)
 *   POST   /api/inbox/:id/undo        take my answer back
 *   PATCH  /api/inbox/:id/read        read / unread
 *   POST   /api/inbox/:id/archive     archive
 *   POST   /api/inbox/:id/unarchive   restore
 *   DELETE /api/inbox/:id             delete the message
 *
 * Omitting `status` asks for the ACTIVE view (open + answered); the
 * Archived tab passes `status=archived` explicitly. `taskId` narrows the
 * list to one Task's messages — the Task page uses it (self-build slice
 * Q) to find the open fleet question a parked run is waiting on, because
 * the run row itself cannot name its question.
 */

export {
    INBOX_DECISION_PAGE_SIZE,
    INBOX_MAX_REPLY_CHARS,
    INBOX_POLL_INTERVAL_MS,
    isAwaitingReply,
    isFleetQuestion,
    type InboxDecision,
    type InboxDecisionCounts,
    type InboxDecisionFilters,
    type InboxItem,
    type InboxItemKind,
    type InboxItemOption,
    type InboxItemSourceMeta,
    type InboxItemSourceType,
    type InboxItemStatus,
    type InboxReplyOutcome,
    type InboxReplyRouted,
} from './inbox.shared';
import type {
    InboxDecision,
    InboxDecisionArchivePreview,
    InboxDecisionArchiveResult,
    InboxDecisionCounts,
    InboxDecisionFilters,
    InboxItem,
    InboxItemSourceType,
    InboxItemStatus,
    InboxReplyOutcome,
    InboxUndoOutcome,
} from './inbox.shared';

export interface InboxListResult {
    data: InboxItem[];
    meta: { total: number; limit: number; offset: number; unreadCount: number };
}

export interface ListInboxInput {
    /** Omitted = the active view (everything not archived). */
    status?: InboxItemStatus;
    /** The API clamps to 1–100 and defaults to 50. */
    limit?: number;
    offset?: number;
    /** Only this Task's messages (owner-scoped server-side, like everything here). */
    taskId?: string;
    /**
     * Only messages from this producer — `fleet-run` is the Inbox's
     * "From your fleet" filter (self-build slice AU).
     */
    sourceType?: InboxItemSourceType;
}

export interface ReplyInboxInput {
    text?: string;
    optionId?: string;
    /**
     * My Decisions — opt into the decision answer rule: a rejection, or an
     * option other than the recommended one, must carry `text` saying why.
     */
    requireReason?: boolean;
    /** Approving a stopped action that changed since: the change the person has seen. */
    confirmedChange?: string;
}

export interface InboxDecisionListResult {
    data: InboxDecision[];
    meta: {
        total: number;
        limit: number;
        offset: number;
        openCount: number;
        blockingCount: number;
        lastRaisedAt: string | null;
        /**
         * Continues right after the last row of this page; `null` when
         * nothing ranks after it. Optional: an API that predates it omits it.
         */
        nextCursor?: string | null;
    };
}

export interface ListInboxDecisionsInput extends Partial<InboxDecisionFilters> {
    /** Only this decision, wherever it ranks in the queue. */
    id?: string;
    /** The API refuses above 100 and defaults to 25. */
    limit?: number;
    offset?: number;
    /**
     * The previous page's `meta.nextCursor`. Prefer it to `offset` for
     * "Load more": a live queue re-ranks between reads, and an offset into
     * it skips or repeats decisions.
     */
    cursor?: string;
}

/** What narrows the decision view, whichever tab it is on. */
export type InboxDecisionNarrowing = Omit<Partial<InboxDecisionFilters>, 'tab'>;

function setNarrowingParams(params: URLSearchParams, input?: InboxDecisionNarrowing): void {
    if (input?.kind) params.set('kind', input.kind);
    if (input?.agentId) params.set('agentId', input.agentId);
    if (input?.taskId) params.set('taskId', input.taskId);
    if (input?.missionId) params.set('missionId', input.missionId);
    if (input?.q) params.set('q', input.q);
}

function buildDecisionsEndpoint(input?: ListInboxDecisionsInput): string {
    const params = new URLSearchParams();
    if (input?.id) params.set('id', input.id);
    if (input?.tab) params.set('status', input.tab);
    setNarrowingParams(params, input);
    if (input?.limit) params.set('limit', String(input.limit));
    if (input?.offset && input.offset > 0) params.set('offset', String(input.offset));
    if (input?.cursor) params.set('cursor', input.cursor);
    const qs = params.toString();
    return qs ? `/inbox/decisions?${qs}` : '/inbox/decisions';
}

function buildArchiveAllEndpoint(input: InboxDecisionNarrowing): string {
    const params = new URLSearchParams();
    setNarrowingParams(params, input);
    const qs = params.toString();
    return qs ? `/inbox/decisions/archive-all?${qs}` : '/inbox/decisions/archive-all';
}

function buildListEndpoint(input?: ListInboxInput): string {
    const params = new URLSearchParams();
    if (input?.status) params.set('status', input.status);
    if (input?.limit) params.set('limit', String(input.limit));
    if (input?.offset && input.offset > 0) params.set('offset', String(input.offset));
    if (input?.taskId) params.set('taskId', input.taskId);
    if (input?.sourceType) params.set('sourceType', input.sourceType);
    const qs = params.toString();
    return qs ? `/inbox?${qs}` : '/inbox';
}

export const inboxAPI = {
    async list(input?: ListInboxInput): Promise<InboxListResult> {
        return serverFetch<InboxListResult>(buildListEndpoint(input), { method: 'GET' });
    },

    async unreadCount(): Promise<number> {
        const result = await serverFetch<{ count: number }>('/inbox/unread-count', {
            method: 'GET',
        });
        return result?.count ?? 0;
    },

    /**
     * My Decisions — the Inbox items that need the human to decide,
     * ranked blocking-first on the open tab, plus the header counts.
     */
    async listDecisions(input?: ListInboxDecisionsInput): Promise<InboxDecisionListResult> {
        return serverFetch<InboxDecisionListResult>(buildDecisionsEndpoint(input), {
            method: 'GET',
        });
    },

    async decisionCounts(): Promise<InboxDecisionCounts> {
        return serverFetch<InboxDecisionCounts>('/inbox/decisions/counts', { method: 'GET' });
    },

    /** Reads only: how many open decisions match, and the ids of the oldest 200. */
    async previewArchiveAll(filters: InboxDecisionNarrowing): Promise<InboxDecisionArchivePreview> {
        return serverFetch<InboxDecisionArchivePreview>(buildArchiveAllEndpoint(filters), {
            method: 'GET',
        });
    },

    async archiveDecisions(ids: string[]): Promise<InboxDecisionArchiveResult> {
        return serverMutation<InboxDecisionArchiveResult>({
            endpoint: '/inbox/decisions/archive-all',
            data: { ids },
            method: 'POST',
            wrapInData: false,
        });
    },

    /**
     * `null` for a missing item AND for another owner's — the API 404s
     * identically in both cases, so the page says "not here" for either
     * rather than leaking which ids exist. A failed read throws: the item
     * may well be there.
     */
    async get(id: string): Promise<InboxItem | null> {
        try {
            const endpoint = `/inbox/${encodeAddressPart(id)}`;
            return await serverFetch<InboxItem>(endpoint, { method: 'GET' });
        } catch (error) {
            if (isNotThere(error)) return null;
            throw error;
        }
    },

    async reply(id: string, input: ReplyInboxInput): Promise<InboxReplyOutcome> {
        return serverMutation<InboxReplyOutcome>({
            endpoint: `/inbox/${id}/reply`,
            data: input,
            method: 'POST',
            wrapInData: false,
        });
    },

    async undo(id: string): Promise<InboxUndoOutcome> {
        return serverMutation<InboxUndoOutcome>({
            endpoint: `/inbox/${id}/undo`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    async setRead(id: string, unread: boolean): Promise<InboxItem> {
        return serverMutation<InboxItem>({
            endpoint: `/inbox/${id}/read`,
            data: { unread },
            method: 'PATCH',
            wrapInData: false,
        });
    },

    async setArchived(id: string, archived: boolean): Promise<InboxItem> {
        return serverMutation<InboxItem>({
            endpoint: `/inbox/${id}/${archived ? 'archive' : 'unarchive'}`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    async remove(id: string): Promise<void> {
        await serverMutation<{ deleted: true; itemId: string }>({
            endpoint: `/inbox/${id}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },
};
