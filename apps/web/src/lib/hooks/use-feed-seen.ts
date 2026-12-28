'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    FEED_AWAY_MIN_MS,
    type FeedAwaySummaryResponseDto,
    type FeedPageDto,
    type FeedSeenDto,
    type FeedSeenRequestDto,
} from '@ever-works/contracts';
import { dismissFeedAwaySummary, getFeedAwaySummary, markFeedSeen } from '@/app/actions/feed';
import type { FeedVisitStart } from '@/components/feed/feed-news';

/** The feed has to be in front of the person this long before anything counts as seen. */
export const FEED_SEEN_DWELL_MS = 3_000;
const CHECK_INTERVAL_MS = 1_000;
const MIN_GAP_MS = 2_000;
const RETRY_GAP_MS = 30_000;
/** How often a person who only watches says so: the server measures an absence from the last visit. */
const PRESENCE_GAP_MS = 5 * 60_000;

interface FeedVisit {
    start: FeedVisitStart;
    /** Every mark the server held during this visit. */
    marks: string[];
    /** `null` until the server answered. */
    away: FeedAwaySummaryResponseDto | null;
}

interface InterruptedVisit {
    visit: FeedVisit;
    unseenCount: number | null;
    leftAt: number;
    /** When the newest page of that visit was read, by the server's clock (ISO). */
    readAsOf: string;
}

/**
 * The visit a person left by opening an entry or another view. Coming back
 * continues it, so the line stays where it was. Written in effects only: it
 * never exists on the server.
 */
let interrupted: InterruptedVisit | null = null;

function beginVisit(head: FeedPageDto | null): FeedVisit | null {
    if (!head?.asOf || head.unseenCount === undefined) return null;
    const lastSeenEntryId = head.lastSeenEntryId ?? null;
    return {
        start: {
            asOf: head.asOf,
            unseenCount: head.unseenCount,
            lastSeenAt: head.lastSeenAt ?? null,
            lastSeenEntryId,
        },
        marks: lastSeenEntryId ? [lastSeenEntryId] : [],
        away: null,
    };
}

/** Only when the server still holds a mark of that visit: another person or workspace never does. */
function mayContinue(left: InterruptedVisit, head: FeedPageDto): boolean {
    if (!head.lastSeenEntryId) return false;
    const isRecent = Date.now() - left.leftAt < FEED_AWAY_MIN_MS;
    const isSameReader = left.visit.marks.includes(head.lastSeenEntryId);
    return isRecent && isSameReader;
}

/** A page the router kept from before the last visit ended: its mark and count are from back then. */
function isKeptPage(head: FeedPageDto, left: InterruptedVisit): boolean {
    if (!head.asOf) return false;
    return Date.parse(head.asOf) <= Date.parse(left.readAsOf);
}

function timeSinceLastSeen({ asOf, lastSeenAt }: FeedVisitStart): number {
    if (!lastSeenAt) return 0;
    return Date.parse(asOf) - Date.parse(lastSeenAt);
}

/** The last visit was no earlier than the mark, so a fresh mark needs no question to the server. */
function mayHaveBeenAway({ start, away }: FeedVisit): boolean {
    if (away || start.unseenCount === 0) return false;
    return timeSinceLastSeen(start) >= FEED_AWAY_MIN_MS;
}

function withMark(visit: FeedVisit, { lastSeenEntryId }: FeedSeenDto): FeedVisit {
    if (!lastSeenEntryId || visit.marks.includes(lastSeenEntryId)) return visit;
    return { ...visit, marks: [...visit.marks, lastSeenEntryId] };
}

async function sendMark(request: FeedSeenRequestDto): Promise<FeedSeenDto | null> {
    const answer = await markFeedSeen(request).catch(() => null);
    return answer?.success ? answer.data : null;
}

interface UseFeedSeenOptions {
    head: FeedPageDto | null;
    /** The newest entry of the whole feed, or `null` while a filter hides some. */
    newestId: string | null;
    isNewestOnScreen: () => boolean;
}

export interface FeedSeen {
    start: FeedVisitStart | null;
    away: FeedAwaySummaryResponseDto | null;
    summarizing: boolean;
    unseenCount: number | null;
    marking: boolean;
    /** Resolves to `false` when the server did not take it. */
    markAllSeen: () => Promise<boolean>;
    dismissAway: () => void;
    retryAway: () => void;
}

/**
 * Live Feed — what is new on this visit, and how the mark on the server moves
 * on: by itself once the newest entry was in front of the person, or at once
 * through `markAllSeen`.
 */
export function useFeedSeen({ head, newestId, isNewestOnScreen }: UseFeedSeenOptions): FeedSeen {
    const [visit, setVisit] = useState<FeedVisit | null>(() => beginVisit(head));
    const [unseenCount, setUnseenCount] = useState<number | null>(null);
    const [summarizing, setSummarizing] = useState(false);
    const [marking, setMarking] = useState(false);

    const begunRef = useRef(false);
    /** A page read before a long absence: the next visit begins with a newer one. */
    const staleHeadRef = useRef<FeedPageDto | null>(null);
    const latestRef = useRef({
        head,
        visit,
        newestId,
        isNewestOnScreen,
        summarizing,
        marking,
        unseenCount,
    });
    useEffect(() => {
        latestRef.current = {
            head,
            visit,
            newestId,
            isNewestOnScreen,
            summarizing,
            marking,
            unseenCount,
        };
    });

    const summarize = useCallback(async (start: FeedVisitStart) => {
        setSummarizing(true);
        const answer = await getFeedAwaySummary().catch(() => null);
        setSummarizing(false);
        const away: FeedAwaySummaryResponseDto = answer?.success
            ? answer.data
            : { state: 'failed', awayForMs: timeSinceLastSeen(start) };
        setVisit((current) => {
            // Everything was marked as seen in the meantime, or a new visit began.
            if (current?.start !== start) return current;
            return { ...current, away };
        });
    }, []);

    useEffect(() => {
        if (!head || head === staleHeadRef.current) return;
        const left = begunRef.current ? null : interrupted;
        let resumed: InterruptedVisit | null = null;
        if (left && mayContinue(left, head)) resumed = left;
        if (left && !resumed && isKeptPage(head, left)) {
            // The next answer of the server says what is new.
            staleHeadRef.current = head;
            setVisit(null);
            return;
        }
        if (left) interrupted = null;
        // The page a visit is resumed with can be the one it began with: its count is outdated.
        setUnseenCount((current) =>
            resumed ? resumed.unseenCount : (head.unseenCount ?? current),
        );
        if (begunRef.current) return;
        const next = resumed?.visit ?? beginVisit(head);
        if (!next) return;
        begunRef.current = true;
        setVisit(next);
        if (mayHaveBeenAway(next)) void summarize(next.start);
    }, [head, summarize]);

    useEffect(
        () => () => {
            const { visit: left, unseenCount: count, head: read } = latestRef.current;
            if (!left) return;
            interrupted = {
                visit: left,
                unseenCount: count,
                leftAt: Date.now(),
                readAsOf: read?.asOf ?? left.start.asOf,
            };
        },
        [],
    );

    useEffect(() => {
        let hiddenAt = document.hidden ? Date.now() : null;
        const onVisibilityChange = () => {
            if (document.hidden) {
                hiddenAt = Date.now();
                return;
            }
            const wasAway = hiddenAt !== null && Date.now() - hiddenAt >= FEED_AWAY_MIN_MS;
            hiddenAt = null;
            if (!wasAway) return;
            begunRef.current = false;
            staleHeadRef.current = latestRef.current.head;
            setVisit(null);
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, []);

    useEffect(() => {
        let attentiveSince: number | null = null;
        let sentAt = 0;
        let notBefore = 0;
        let markedId: string | null = null;

        const nextRequest = (now: number): FeedSeenRequestDto | null => {
            const latest = latestRef.current;
            const hasNews = latest.newestId !== null && latest.newestId !== markedId;
            if (hasNews && latest.newestId && latest.isNewestOnScreen()) {
                return { upToActivityId: latest.newestId };
            }
            const seenAt = latest.visit?.start.lastSeenAt;
            const isPresenceDue = now - sentAt >= PRESENCE_GAP_MS;
            return seenAt && isPresenceDue ? { upToCreatedAt: seenAt } : null;
        };

        const advance = async (now: number) => {
            const request = nextRequest(now);
            if (!request) return;
            sentAt = now;
            notBefore = Number.POSITIVE_INFINITY;
            const answer = await sendMark(request);
            notBefore = Date.now() + (answer ? MIN_GAP_MS : RETRY_GAP_MS);
            if (!answer) return;
            markedId = request.upToActivityId ?? markedId;
            setUnseenCount(answer.unseenCount);
            setVisit((current) => (current ? withMark(current, answer) : current));
        };

        const timer = setInterval(() => {
            const now = Date.now();
            if (document.hidden || !document.hasFocus()) {
                attentiveSince = null;
                return;
            }
            attentiveSince ??= now;
            const latest = latestRef.current;
            // The summary counts from the mark, so the mark waits for it, also while it can be retried.
            const isSummaryOpen = latest.summarizing || latest.visit?.away?.state === 'failed';
            const isBusy = isSummaryOpen || latest.marking;
            const isReady = latest.visit !== null && !isBusy && now >= notBefore;
            if (isReady && now - attentiveSince >= FEED_SEEN_DWELL_MS) void advance(now);
        }, CHECK_INTERVAL_MS);
        return () => clearInterval(timer);
    }, []);

    const markAllSeen = useCallback(async () => {
        const asOf = latestRef.current.head?.asOf;
        if (!asOf || latestRef.current.marking) return true;
        setMarking(true);
        const answer = await sendMark({ upToCreatedAt: asOf });
        setMarking(false);
        if (!answer) return false;
        setUnseenCount(answer.unseenCount);
        setVisit((current) => {
            if (!current) return current;
            const start = { ...answer, asOf };
            return { ...withMark(current, answer), start, away: { state: 'none' } };
        });
        return true;
    }, []);

    const dismissAway = useCallback(() => {
        setVisit((current) => (current ? { ...current, away: { state: 'none' } } : current));
        void dismissFeedAwaySummary().catch(() => undefined);
    }, []);

    const retryAway = useCallback(() => {
        const start = latestRef.current.visit?.start;
        if (start) void summarize(start);
    }, [summarize]);

    return {
        start: visit?.start ?? null,
        away: visit?.away ?? null,
        summarizing,
        unseenCount,
        marking,
        markAllSeen,
        dismissAway,
        retryAway,
    };
}
