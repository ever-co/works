'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { EmailMessageListItem } from '@/lib/api/email-addresses';

/**
 * EW-681 / T33 — client-side hook for a per-Agent inbox.
 *
 * The notifications-v2 spec called for an SWR hook, but SWR is not a
 * dependency of `apps/web` (same constraint that drove
 * `use-organizations.ts`). We implement the same surface — shared
 * per-agent cache + `mutate()` to revalidate — with a module-level
 * store + `useSyncExternalStore`, fetching the BFF proxy at
 * `GET /api/email/messages?agentId=…`.
 *
 * `mutate()` is what the SSE hook (T34, `useInboxStream`) calls when a
 * new inbound message arrives, so the list refreshes without a manual
 * reload.
 *
 * The store holds one list for all messages and one for each direction. A
 * refresh reads as many messages as are loaded, so what arrives shows at the
 * top and the older pages below stay. The lists and the chosen filter outlive
 * the page: they are still there when the person comes back from a message.
 *
 * Surface:
 *   - `messages` — `EmailMessageListItem[]` (defaults to `[]`).
 *   - `total` — how many there are on the server for the chosen filter.
 *   - `isLoading` — `true` until the first fetch resolves.
 *   - `error` — `Error | null`.
 *   - `mutate()` — re-runs the fetch + updates all subscribers.
 *   - `filter`, `setFilter()` — both directions, or one.
 *   - `loadOlder()` — adds the next page below the list.
 *   - `retry()` — reads a list that failed again, with `isLoading` meanwhile.
 */

export type InboxFilter = 'all' | EmailMessageListItem['direction'];

export const INBOX_PAGE_SIZE = 50;

/** The most the API gives in one answer. */
const MAX_PER_REQUEST = 100;

type Listener = () => void;

interface InboxPage {
    messages: EmailMessageListItem[];
    total: number;
}

interface InboxList {
    messages: EmailMessageListItem[];
    /** `null` until the server said it. */
    total: number | null;
    isLoading: boolean;
    error: Error | null;
    isLoadingOlder: boolean;
    olderFailed: boolean;
}

interface InboxStore {
    filter: InboxFilter;
    lists: Record<InboxFilter, InboxList>;
    /** The number of the last refresh that was started and of the last one that is on the screen. */
    refreshes: Record<InboxFilter, { started: number; shown: number }>;
    listeners: Set<Listener>;
}

const UNREAD_LIST: InboxList = {
    messages: [],
    total: null,
    isLoading: true,
    error: null,
    isLoadingOlder: false,
    olderFailed: false,
};

const stores = new Map<string, InboxStore>();

function newStore(): InboxStore {
    return {
        filter: 'all',
        lists: { all: UNREAD_LIST, inbound: UNREAD_LIST, outbound: UNREAD_LIST },
        refreshes: {
            all: { started: 0, shown: 0 },
            inbound: { started: 0, shown: 0 },
            outbound: { started: 0, shown: 0 },
        },
        listeners: new Set(),
    };
}

function getStore(agentId: string): InboxStore {
    let store = stores.get(agentId);
    if (!store) {
        store = newStore();
        stores.set(agentId, store);
    }
    return store;
}

function emit(store: InboxStore): void {
    for (const l of store.listeners) l();
}

function showOnly(agentId: string, filter: InboxFilter): void {
    const store = getStore(agentId);
    store.filter = filter;
    emit(store);
}

function updateList(store: InboxStore, filter: InboxFilter, change: Partial<InboxList>): void {
    store.lists[filter] = { ...store.lists[filter], ...change };
    emit(store);
}

function asError(err: unknown): Error {
    if (err instanceof Error) return err;
    return new Error(String(err));
}

async function fetchPage(
    agentId: string,
    filter: InboxFilter,
    limit: number,
    offset: number,
): Promise<InboxPage> {
    const query = new URLSearchParams({
        agentId,
        limit: String(limit),
        offset: String(offset),
        includeTotal: 'true',
    });
    if (filter !== 'all') query.set('direction', filter);
    // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
    const res = await fetch(`/api/email/messages?${query.toString()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Inbox fetch failed: ${res.status}`);
    const body = (await res.json()) as Partial<InboxPage>;
    const messages = body.messages ?? [];
    return { messages, total: body.total ?? offset + messages.length };
}

function compareDescending(one: string, other: string): number {
    if (one === other) return 0;
    if (one < other) return 1;
    return -1;
}

/** The same order as the API: newest first, and the id settles messages of the same moment. */
function compareNewestFirst(one: EmailMessageListItem, other: EmailMessageListItem): number {
    const byTime = compareDescending(one.createdAt, other.createdAt);
    if (byTime !== 0) return byTime;
    return compareDescending(one.id, other.id);
}

/** Each message once, newest first. The first one of two with the same id stays. */
function joinMessages(...parts: EmailMessageListItem[][]): EmailMessageListItem[] {
    const byId = new Map<string, EmailMessageListItem>();
    for (const message of parts.flat()) {
        if (!byId.has(message.id)) byId.set(message.id, message);
    }
    return [...byId.values()].sort(compareNewestFirst);
}

async function fetchNewest(
    agentId: string,
    filter: InboxFilter,
    count: number,
): Promise<InboxPage> {
    const messages: EmailMessageListItem[] = [];
    while (true) {
        const limit = Math.min(count - messages.length, MAX_PER_REQUEST);
        const page = await fetchPage(agentId, filter, limit, messages.length);
        messages.push(...page.messages);
        const isLastPage = page.messages.length < limit || messages.length >= count;
        if (isLastPage) return { messages: joinMessages(messages), total: page.total };
    }
}

/** The messages just read, and below them the older ones that were loaded before. */
function withOlder(newest: InboxPage, loaded: EmailMessageListItem[]): EmailMessageListItem[] {
    const { messages, total } = newest;
    const last = messages.at(-1);
    const isWholeInbox = messages.length >= total;
    if (!last || isWholeInbox) return messages;
    // Without a message in common there may be unread ones in between: a list with a hole in it
    // would look complete.
    const readIds = new Set(messages.map((message) => message.id));
    const isConnected = loaded.some((message) => readIds.has(message.id));
    if (!isConnected) return messages;
    const older = loaded.filter((message) => compareNewestFirst(last, message) < 0);
    return joinMessages(messages, older);
}

async function refreshList(agentId: string, filter: InboxFilter): Promise<void> {
    const store = getStore(agentId);
    const refreshes = store.refreshes[filter];
    refreshes.started += 1;
    const turn = refreshes.started;
    const count = Math.max(store.lists[filter].messages.length, INBOX_PAGE_SIZE);
    let change: Partial<InboxList>;
    try {
        const newest = await fetchNewest(agentId, filter, count);
        const messages = withOlder(newest, store.lists[filter].messages);
        change = { messages, total: newest.total, error: null };
    } catch (err) {
        change = { error: asError(err) };
    }
    // An answer that was overtaken by a later one would take new messages away again.
    if (turn < refreshes.shown) return;
    refreshes.shown = turn;
    updateList(store, filter, { ...change, isLoading: false });
}

async function refreshShown(agentId: string): Promise<void> {
    const shown = getStore(agentId).filter;
    const refreshes = [refreshList(agentId, shown)];
    // The heading counts the messages and the waiting drafts of both directions.
    if (shown !== 'all') refreshes.push(refreshList(agentId, 'all'));
    await Promise.all(refreshes);
}

/** Reads the shown list again after it failed, and says meanwhile that it is loading. */
async function retryShown(agentId: string): Promise<void> {
    const store = getStore(agentId);
    updateList(store, store.filter, { isLoading: true, error: null });
    await refreshShown(agentId);
}

async function loadOlderMessages(agentId: string): Promise<void> {
    const store = getStore(agentId);
    const filter = store.filter;
    if (store.lists[filter].isLoadingOlder) return;
    updateList(store, filter, { isLoadingOlder: true, olderFailed: false });
    try {
        // The screen may still show the list it came with, while nothing was read here yet.
        if (store.lists[filter].messages.length === 0) await refreshList(agentId, filter);
        const offset = store.lists[filter].messages.length;
        const page = await fetchPage(agentId, filter, INBOX_PAGE_SIZE, offset);
        updateList(store, filter, {
            messages: joinMessages(store.lists[filter].messages, page.messages),
            total: page.total,
            isLoadingOlder: false,
        });
    } catch {
        updateList(store, filter, { isLoadingOlder: false, olderFailed: true });
    }
}

export interface UseAgentInboxResult extends InboxList {
    /** How many messages of both directions there are. `null` until the server said it. */
    totalOfAll: number | null;
    /** The loaded messages of both directions, whatever the filter shows. */
    messagesOfAll: EmailMessageListItem[];
    filter: InboxFilter;
    setFilter: (filter: InboxFilter) => void;
    loadOlder: () => Promise<void>;
    retry: () => Promise<void>;
    mutate: () => Promise<void>;
}

export function useAgentInbox(agentId: string): UseAgentInboxResult {
    const store = getStore(agentId);

    const subscribe = useCallback(
        (listener: Listener) => {
            store.listeners.add(listener);
            return () => store.listeners.delete(listener);
        },
        [store],
    );

    const filter = useSyncExternalStore<InboxFilter>(
        subscribe,
        () => store.filter,
        () => 'all',
    );
    const list = useSyncExternalStore(
        subscribe,
        () => store.lists[store.filter],
        () => UNREAD_LIST,
    );
    const all = useSyncExternalStore(
        subscribe,
        () => store.lists.all,
        () => UNREAD_LIST,
    );

    const setFilter = useCallback((next: InboxFilter) => showOnly(agentId, next), [agentId]);

    const loadOlder = useCallback(() => loadOlderMessages(agentId), [agentId]);

    const retry = useCallback(() => retryShown(agentId), [agentId]);

    const mutate = useCallback(() => refreshShown(agentId), [agentId]);

    useEffect(() => {
        // Fetch once per agent and filter on mount (and whenever one of them changes).
        void refreshShown(agentId);
    }, [agentId, filter]);

    return {
        ...list,
        totalOfAll: all.total,
        messagesOfAll: all.messages,
        filter,
        setFilter,
        loadOlder,
        retry,
        mutate,
    };
}
