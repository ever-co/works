import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { inboxAPI } from '@/lib/api/inbox';
import {
    INBOX_DECISION_PAGE_SIZE,
    parseDecisionFilters,
    type InboxDecision,
    type InboxDecisionCounts,
    type InboxDecisionTab,
    type InboxItem,
    type LinkedDecision,
    type LinkedMessage,
} from '@/lib/api/inbox.shared';
import { loadErrorText } from '@/lib/api/load-error-text';
import { InboxClient, InboxDecisionsClient, type InboxView } from '@/components/inbox';

export async function generateMetadata({
    searchParams,
}: {
    searchParams: InboxSearchParams;
}): Promise<Metadata> {
    const params = await searchParams;
    if (firstParam(params.view) === 'decisions') {
        const t = await getTranslations('dashboard.inbox.decisions');
        return { title: t('title') };
    }
    const t = await getTranslations('dashboard.inbox');
    return { title: t('title') };
}

const PAGE_SIZE = 100;

type InboxSearchParams = Promise<{
    view?: string | string[];
    id?: string | string[];
    /** `fleet` = only questions and notices from fleet runs (self-build slice AU). */
    source?: string | string[];
    /** My Decisions view filters — see `parseDecisionFilters`. */
    tab?: string | string[];
    kind?: string | string[];
    agentId?: string | string[];
    taskId?: string | string[];
    missionId?: string | string[];
    q?: string | string[];
}>;

function firstParam(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

/**
 * The linked decision when the first page does not hold it, whatever filters are on. An open one is
 * always shown; one that was answered or archived only in its own tab.
 */
async function readLinkedDecision(id: string, tab: InboxDecisionTab): Promise<LinkedDecision> {
    try {
        const item = await inboxAPI.get(id);
        if (!item) return { id, state: 'gone' };

        const isShownHere = item.status === 'open' || item.status === tab;
        if (isShownHere) {
            // Only the list knows what the decision is about: the Agent, the Task, what waits on it.
            const found = await inboxAPI.listDecisions({ tab: item.status, id, limit: 1 });
            const decision = found?.data?.[0];
            if (!decision) return { id, state: 'gone' };
            return { id, state: 'shown', decision };
        }
        if (item.status === 'answered') {
            return { id, state: 'answered', answeredAt: item.answeredAt ?? item.updatedAt };
        }
        return { id, state: 'archived' };
    } catch (error) {
        unstable_rethrow(error);
        return { id, state: 'failed' };
    }
}

/** The linked message when the rows on the page do not hold it. */
async function readLinkedMessage(id: string): Promise<LinkedMessage> {
    try {
        const item = await inboxAPI.get(id);
        if (!item) return { id, state: 'gone' };
        return { id, state: 'shown', item };
    } catch (error) {
        unstable_rethrow(error);
        return { id, state: 'failed' };
    }
}

function isListed(rows: ReadonlyArray<{ id: string }>, id: string): boolean {
    return rows.some((row) => row.id === id);
}

/**
 * Inbox (operator message center) — `/inbox`.
 *
 * Server-fetches the active or archived view and hands load failures to
 * the client rather than rendering an empty inbox: "nothing is waiting
 * on you" and "we could not ask" must never look the same on a surface
 * whose whole job is telling the human what is blocked.
 *
 * `?id=` is the deep link the bell's "Open inbox" action and the channel
 * notifications carry. When the fetched page does not hold that row, it is
 * read by itself, and the client shows it on top or says why it cannot.
 *
 * `?view=decisions` is My Decisions: the same items read as a ranked
 * decision queue, with its own tabs (`?tab=open|answered|archived`) and
 * filters (`?kind= ?agentId= ?taskId= ?missionId= ?q=`) in the URL so any
 * state of the queue is linkable. A failed read reaches the client as an
 * error for the same reason as above.
 */
export default async function InboxPage({ searchParams }: { searchParams: InboxSearchParams }) {
    const params = await searchParams;
    const viewParam = firstParam(params.view);
    const view: InboxView =
        viewParam === 'archived' ? 'archived' : viewParam === 'decisions' ? 'decisions' : 'active';
    const selectedId = firstParam(params.id);

    if (view === 'decisions') {
        const filters = parseDecisionFilters(params);
        let decisions: InboxDecision[] = [];
        let total = 0;
        let counts: InboxDecisionCounts | null = null;
        let nextCursor: string | null | undefined;
        let decisionsError: string | null = null;
        try {
            const result = await inboxAPI.listDecisions({
                ...filters,
                limit: INBOX_DECISION_PAGE_SIZE,
            });
            decisions = result?.data ?? [];
            total = result?.meta?.total ?? decisions.length;
            nextCursor = result?.meta?.nextCursor;
            if (result?.meta) {
                counts = {
                    open: result.meta.openCount,
                    blocking: result.meta.blockingCount,
                    lastRaisedAt: result.meta.lastRaisedAt ?? null,
                };
            }
        } catch (err) {
            decisionsError = await loadErrorText(err);
        }
        let linked: LinkedDecision | null = null;
        if (selectedId && !decisionsError && !isListed(decisions, selectedId)) {
            linked = await readLinkedDecision(selectedId, filters.tab);
        }
        return (
            <InboxDecisionsClient
                decisions={decisions}
                total={total}
                counts={counts}
                nextCursor={nextCursor}
                filters={filters}
                selectedId={selectedId}
                linked={linked}
                loadError={decisionsError}
            />
        );
    }

    // `?source=fleet` — the "From your fleet" filter (self-build slice AU):
    // only what fleet runs asked or reported, in the Active or Archived view.
    const fleetOnly = firstParam(params.source) === 'fleet';
    let items: InboxItem[] = [];
    let unreadCount = 0;
    let loadError: string | null = null;
    try {
        const result = await inboxAPI.list({
            // Active = everything not archived, which the API returns when
            // `status` is omitted.
            ...(view === 'archived' ? { status: 'archived' as const } : {}),
            ...(fleetOnly ? { sourceType: 'fleet-run' as const } : {}),
            limit: PAGE_SIZE,
        });
        items = result?.data ?? [];
        unreadCount = result?.meta?.unreadCount ?? 0;
    } catch (err) {
        loadError = await loadErrorText(err);
    }
    let linked: LinkedMessage | null = null;
    if (selectedId && !loadError && !isListed(items, selectedId)) {
        linked = await readLinkedMessage(selectedId);
    }

    return (
        <InboxClient
            items={items}
            unreadCount={unreadCount}
            view={view}
            fleetOnly={fleetOnly}
            selectedId={selectedId}
            linked={linked}
            loadError={loadError}
        />
    );
}
