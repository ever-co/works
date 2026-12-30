import type { FeedEntryDto, FeedSeenDto } from '@ever-works/contracts';

/** How far the person had read when this visit began. Stays put while the mark on the server moves on. */
export interface FeedVisitStart extends FeedSeenDto {
    /** When the visit began, by the server's clock (ISO). */
    asOf: string;
}

export interface FeedNews {
    /** Place of the newest entry already seen, or -1 when it is further down than what is loaded. */
    stopIndex: number;
    /** `null` under a filter: the entries it hides cannot be counted here. */
    count: number | null;
}

/** What the person did themself is never news to them. */
function isNews(entry: FeedEntryDto): boolean {
    return entry.actor.kind !== 'user';
}

function findStopIndex(entries: readonly FeedEntryDto[], start: FeedVisitStart): number {
    const exact = entries.findIndex((entry) => entry.id === start.lastSeenEntryId);
    if (exact >= 0) return exact;
    // That entry is hidden by a filter, or is gone.
    const seenAt = Date.parse(start.lastSeenAt ?? '');
    return entries.findIndex((entry) => Date.parse(entry.createdAt) <= seenAt);
}

/** What is new on this visit, or `null` when nothing is, or when the person was never here before. */
export function describeFeedNews(
    entries: readonly FeedEntryDto[],
    start: FeedVisitStart | null,
    filtered: boolean,
): FeedNews | null {
    if (!start?.lastSeenAt) return null;
    const stopIndex = findStopIndex(entries, start);
    const above = stopIndex < 0 ? entries : entries.slice(0, stopIndex);
    const onScreen = above.filter(isNews).length;
    if (filtered) return onScreen > 0 ? { stopIndex, count: null } : null;

    if (stopIndex >= 0) return onScreen > 0 ? { stopIndex, count: onScreen } : null;
    const startedAt = Date.parse(start.asOf);
    const arrived = above.filter(
        (entry) => isNews(entry) && Date.parse(entry.createdAt) > startedAt,
    ).length;
    const count = start.unseenCount + arrived;
    return count > 0 ? { stopIndex, count } : null;
}
