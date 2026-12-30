'use client';

import { useEffect, useRef, useState } from 'react';
import type {
    ChangelogCategory,
    ChangelogEntryDto,
    ChangelogListResponseDto,
} from '@ever-works/contracts/api';
import { getChangelog, markAllChangelogRead, markChangelogRead } from '@/app/actions/changelog';
import type { ChangelogListStatus } from './ChangelogList';
import { useChangelogReadTracker } from './use-changelog-read-tracker';

/** How long the inline "All caught up" confirmation stays after mark-all-read. */
export const MARKED_ALL_CONFIRMATION_MS = 3000;

export type ChangelogMoreStatus = 'idle' | 'loading' | 'failed';

/** What was last loaded, and for which filter and try. */
interface LoadedFeed {
    category: ChangelogCategory | null;
    attempt: number;
    /** `null` when the load failed. */
    page: ChangelogListResponseDto | null;
    failed: boolean;
    more: ChangelogMoreStatus;
}

interface ChangelogFeedOptions {
    /** The active filter; `null` for All. A change loads that list. */
    category: ChangelogCategory | null;
    /**
     * The first page when the server already read it, `null` when that read
     * failed. Omitted = the feed loads it itself.
     */
    initialPage?: ChangelogListResponseDto | null;
    /** Report a fresh count (or `null` when it became unknown) back to the shell. */
    onUnreadCountChange: (count: number | null) => void;
}

function toFeed(
    category: ChangelogCategory | null,
    attempt: number,
    page: ChangelogListResponseDto | null,
): LoadedFeed {
    return { category, attempt, page, failed: page === null, more: 'idle' };
}

function appendPage(feed: LoadedFeed, next: ChangelogListResponseDto): LoadedFeed {
    const entries = [...(feed.page?.entries ?? []), ...next.entries];
    return { ...feed, page: { ...next, entries }, more: 'idle' };
}

/** The action never throws, but the round trip to it can (a dropped connection, a server restart). */
async function loadPage(
    category: ChangelogCategory | null,
    cursor?: string,
): Promise<ChangelogListResponseDto | null> {
    try {
        const result = await getChangelog({ category: category ?? undefined, cursor });
        return result.success && result.data ? result.data : null;
    } catch {
        return null;
    }
}

/**
 * What's new (AW-14) — the state behind a list of entries: loading per filter,
 * paging, read marks and "Mark all as read". Shared by the panel and the page,
 * so an entry becomes read in the same way on both.
 */
export function useChangelogFeed({
    category,
    initialPage,
    onUnreadCountChange,
}: ChangelogFeedOptions) {
    /** Bumped by "Try again" to re-run the load for the same filter. */
    const [attempt, setAttempt] = useState(0);
    const [loaded, setLoaded] = useState<LoadedFeed | null>(() =>
        initialPage === undefined ? null : toFeed(category, 0, initialPage),
    );
    const [readSlugs, setReadSlugs] = useState<ReadonlySet<string>>(() => new Set());
    const [markingAll, setMarkingAll] = useState(false);
    const [markedAll, setMarkedAll] = useState(false);

    const onUnreadCountChangeRef = useRef(onUnreadCountChange);
    useEffect(() => {
        onUnreadCountChangeRef.current = onUnreadCountChange;
    });

    // Loads the page for the current filter. A load superseded by a newer
    // filter or retry is ignored. The page the server read is used as it is
    // until the reader asks for another list.
    const givenRef = useRef(initialPage === undefined ? null : { category, page: initialPage });
    useEffect(() => {
        const given = givenRef.current;
        if (given?.category === category && attempt === 0) {
            onUnreadCountChangeRef.current(given.page?.unreadCount ?? null);
            return undefined;
        }
        givenRef.current = null;
        let superseded = false;
        void loadPage(category).then((page) => {
            if (superseded) {
                return;
            }
            setLoaded(toFeed(category, attempt, page));
            // Spec S-10 — hide the badge rather than show a stale number.
            onUnreadCountChangeRef.current(page?.unreadCount ?? null);
        });
        return () => {
            superseded = true;
        };
    }, [category, attempt]);

    useEffect(() => {
        if (!markedAll) {
            return undefined;
        }
        const timer = setTimeout(() => setMarkedAll(false), MARKED_ALL_CONFIRMATION_MS);
        return () => clearTimeout(timer);
    }, [markedAll]);

    const isCurrent = loaded?.category === category && loaded.attempt === attempt;
    const page = loaded?.page ?? null;
    const entries: ChangelogEntryDto[] = page?.entries ?? [];

    let status: ChangelogListStatus = 'loading';
    if (isCurrent) {
        status = loaded.failed ? 'error' : 'ready';
    }

    /**
     * Bumped each time "Mark all as read" succeeds. Its response already
     * accounts for every entry, so a per-entry write that was sent before it
     * arrived carries a count that is at best equal and at worst stale — that
     * count is dropped rather than put back on the badge.
     */
    const markAllGenerationRef = useRef(0);

    const addReadSlugs = (slugs: string[]) =>
        setReadSlugs((previous) => new Set([...previous, ...slugs]));

    const tracker = useChangelogReadTracker({
        flush: async (slugs) => {
            const generation = markAllGenerationRef.current;
            const result = await markChangelogRead(slugs);
            if (result.success && generation !== markAllGenerationRef.current) {
                return { success: true };
            }
            return result;
        },
        onRead: addReadSlugs,
        onUnreadCount: (fresh) => onUnreadCountChangeRef.current(fresh),
    });

    const markAllRead = async () => {
        setMarkingAll(true);
        const result = await markAllChangelogRead().catch(() => ({
            success: false as const,
            unreadCount: undefined,
        }));
        setMarkingAll(false);
        if (!result.success) {
            // Spec §9.2 — a refused mark-all changes nothing and is retryable.
            setLoaded((current) => current && { ...current, failed: true });
            return;
        }
        markAllGenerationRef.current += 1;
        addReadSlugs(entries.map((entry) => entry.slug));
        onUnreadCountChangeRef.current(result.unreadCount ?? 0);
        setMarkedAll(true);
    };

    const loadMore = async () => {
        const cursor = page?.nextCursor;
        if (!cursor) {
            return;
        }
        // Another filter or a newer load in the meantime has another cursor and is left alone.
        const change = (apply: (feed: LoadedFeed) => LoadedFeed) =>
            setLoaded((current) => {
                const isSameList =
                    current?.category === category && current.page?.nextCursor === cursor;
                return isSameList ? apply(current) : current;
            });
        change((feed) => ({ ...feed, more: 'loading' }));
        const next = await loadPage(category, cursor);
        if (!next) {
            change((feed) => ({ ...feed, more: 'failed' }));
            return;
        }
        change((feed) => appendPage(feed, next));
    };

    return {
        status,
        entries,
        /** `null` while unknown. */
        categoriesWithEntries: page?.categoriesWithEntries ?? null,
        readSlugs,
        hasUnreadOnScreen: entries.some((entry) => !entry.isRead && !readSlugs.has(entry.slug)),
        retry: () => setAttempt((previous) => previous + 1),
        markAllRead,
        markingAll,
        markedAll,
        hasMore: Boolean(page?.nextCursor),
        moreStatus: loaded?.more ?? 'idle',
        loadMore,
        trackEntry: tracker.track,
        markRead: tracker.markRead,
    };
}
