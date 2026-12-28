import { describe, expect, it } from 'vitest';
import type { FeedEntryDto } from '@ever-works/contracts';

import { describeFeedNews, type FeedVisitStart } from './feed-news';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 28, 8, minute)).toISOString();

const entry = (id: string, minute: number, own = false): FeedEntryDto => ({
    id,
    createdAt: at(minute),
    kind: 'work',
    status: 'completed',
    actionType: 'agent_run_completed',
    actor: own ? { kind: 'user', label: 'You' } : { kind: 'agent', agentId: 'a', label: 'Ivy' },
    narration: { key: 'agentRunCompleted', params: {} },
    target: { type: 'none' },
});

const start = (extra: Partial<FeedVisitStart> = {}): FeedVisitStart => ({
    asOf: at(30),
    unseenCount: 2,
    lastSeenAt: at(10),
    lastSeenEntryId: 'seen',
    ...extra,
});

describe('describeFeedNews', () => {
    const entries = [entry('c', 40), entry('mine', 25, true), entry('b', 20), entry('seen', 10)];

    it('counts what is above the newest entry already seen, without what the person did', () => {
        expect(describeFeedNews(entries, start(), false)).toEqual({ stopIndex: 3, count: 2 });
    });

    it('finds the place by time when that entry is hidden or gone', () => {
        const hidden = [entry('b', 20), entry('older', 5)];
        expect(describeFeedNews(hidden, start(), true)).toEqual({ stopIndex: 1, count: null });
    });

    it('takes the count of the server, plus later arrivals, while the place is not loaded', () => {
        const top = [entry('new', 40), entry('b', 20)];
        const news = describeFeedNews(top, start({ unseenCount: 140 }), false);
        expect(news).toEqual({ stopIndex: -1, count: 141 });
    });

    it('is silent when nothing is new and on the very first visit', () => {
        const onlyMine = [entry('mine', 25, true), entry('seen', 10)];
        expect(describeFeedNews(onlyMine, start(), false)).toBeNull();
        const firstVisit = start({ unseenCount: 0, lastSeenAt: null, lastSeenEntryId: null });
        expect(describeFeedNews(entries, firstVisit, false)).toBeNull();
        expect(describeFeedNews(entries, null, false)).toBeNull();
    });
});
