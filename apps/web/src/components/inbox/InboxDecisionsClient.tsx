'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
    AlertTriangle,
    Archive,
    ArchiveRestore,
    CheckCircle2,
    Loader2,
    PauseCircle,
    Search,
    X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { ShowDateTime } from '@/components/ui/show-datetime';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import {
    INBOX_DECISION_KINDS,
    INBOX_DECISION_MAX_LIMIT,
    INBOX_DECISION_PAGE_SIZE,
    INBOX_POLL_INTERVAL_MS,
    buildDecisionsHref,
    decisionConfidencePercent,
    decisionEmptyState,
    decisionRestartKey,
    hasDecisionFilters,
    rowsBelowFirstPage,
    type InboxDecision,
    type InboxDecisionArchiveResult,
    type InboxDecisionCounts,
    type InboxDecisionFilters,
    type InboxDecisionTab,
    type InboxItem,
    type InboxReplyOutcome,
    type InboxUndoOutcome,
    type LinkedDecision,
    type MissedDecisionLink,
} from '@/lib/api/inbox.shared';
import {
    getInboxDecisionCountsAction,
    listInboxDecisionsAction,
    setInboxItemArchivedAction,
    setInboxItemReadAction,
} from '@/app/actions/dashboard/inbox';
import { InboxArchiveAllDialog } from './InboxArchiveAllDialog';
import { InboxDecisionDetail, type DecisionOutcomeKey } from './InboxDecisionDetail';
import { InboxLinkMark, MissedDecision } from './InboxLinkedNotice';
import { InboxTabs } from './InboxTabs';

interface InboxDecisionsClientProps {
    decisions: InboxDecision[];
    /** Rows matching the filters, across all pages. */
    total: number;
    /** Header counts; `null` when they could not be read (never shown as 0). */
    counts: InboxDecisionCounts | null;
    /**
     * Where "Load more" continues: right after the last row of `decisions`,
     * `null` when nothing ranks after it. `undefined` = the API did not
     * report a cursor, and "Load more" falls back to an offset.
     */
    nextCursor?: string | null;
    filters: InboxDecisionFilters;
    /** From `?id=` — the deep link the Inbox, Home and the Task page carry. */
    selectedId?: string;
    /** That decision, or what became of it, when `decisions` does not hold it. */
    linked?: LinkedDecision | null;
    /** A failed list read. The queue is then NEVER rendered as empty. */
    loadError?: string | null;
}

const DECISION_TABS: readonly InboxDecisionTab[] = ['open', 'answered', 'archived'];

/** Per-browser memory of the last good open count, shown on the error state. */
const LAST_KNOWN_KEY = 'ever-works:inbox-decisions:last-known-open';

function readLastKnownOpen(): number | null {
    try {
        const raw = window.sessionStorage.getItem(LAST_KNOWN_KEY);
        const value = raw === null ? Number.NaN : Number(raw);
        return Number.isFinite(value) ? value : null;
    } catch {
        return null;
    }
}

function writeLastKnownOpen(value: number): void {
    try {
        window.sessionStorage.setItem(LAST_KNOWN_KEY, String(value));
    } catch {
        // Private mode / storage disabled: the error state simply has no hint.
    }
}

function shownDecision(linked: LinkedDecision | null | undefined): InboxDecision | null {
    return linked?.state === 'shown' ? linked.decision : null;
}

function missedDecision(linked: LinkedDecision | null | undefined): MissedDecisionLink | null {
    if (!linked || linked.state === 'shown') return null;
    return linked;
}

/** The linked decision on top, for as long as the rows below do not hold it themselves. */
function withLinkedRow(rows: InboxDecision[], linkedRow: InboxDecision | null): InboxDecision[] {
    if (!linkedRow || rows.some((row) => row.id === linkedRow.id)) return rows;
    return [linkedRow, ...rows];
}

/** A link opens its own decision or none: another one in its place gets answered by mistake. */
function decisionToOpen(rows: readonly InboxDecision[], selectedId?: string): string | null {
    if (!selectedId) return rows[0]?.id ?? null;
    return rows.some((row) => row.id === selectedId) ? selectedId : null;
}

/** The decision after this one, or before it when it is the last. */
function neighbourId(rows: readonly InboxDecision[], id: string): string | null {
    const index = rows.findIndex((row) => row.id === id);
    const neighbour = rows[index + 1] ?? rows[index - 1];
    return neighbour?.id ?? null;
}

/** Keys that should not steal typing inside a form control. */
function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * My Decisions — the Inbox read as a decision queue (`/inbox?view=decisions`).
 *
 * The rows are Inbox items (questions, approvals, escalations) ranked by
 * the API: work stopped behind it first, then escalation confidence, then
 * oldest first. Answering goes through the Inbox reply, which closes the
 * record behind the item and hands the answer to the parked or live run —
 * so this view and the message view can never disagree about what was
 * decided.
 *
 * Two deliberate honesty rules:
 *   - a failed read renders an error, never an empty queue ("nothing needs
 *     you" and "we could not ask" must not look the same);
 *   - the header counts are absent until they are known, never `0`.
 *
 * The counts refresh every 30 s while the tab is visible and not at all
 * while it is hidden; the list itself refreshes when the page revalidates
 * after an answer.
 *
 * "Load more" pages by cursor (the position of the last row held), never
 * by how many rows are held: the queue is live, and an offset into a
 * re-ranked queue skips a decision whenever one ahead of it is answered
 * elsewhere. A page that arrives after the list was re-read from the
 * server is dropped rather than stitched onto rows it does not follow.
 *
 * Whichever decision is on screen counts as opened (the first one, a
 * deep-linked one, or one walked to), so its unread mark clears and its
 * first view is recorded without needing a click.
 *
 * A link opens the decision it names, on top of the list when that does not
 * hold it, or says why it cannot; it never opens another one instead.
 *
 * Archiving puts a decision aside without an answer: it leaves the list only
 * once the server took it, and the Archived tab restores it.
 */
export function InboxDecisionsClient({
    decisions,
    total,
    counts,
    nextCursor,
    filters,
    selectedId,
    linked,
    loadError,
}: InboxDecisionsClientProps) {
    const t = useTranslations('dashboard.inbox.decisions');
    const tInbox = useTranslations('dashboard.inbox');
    const router = useRouter();

    const [rows, setRows] = useState<InboxDecision[]>(decisions);
    const [rowTotal, setRowTotal] = useState(total);
    const [cursor, setCursor] = useState<string | null | undefined>(nextCursor);
    const [headerCounts, setHeaderCounts] = useState<InboxDecisionCounts | null>(counts);
    const [linkedRow, setLinkedRow] = useState(() => shownDecision(linked));
    const [missed, setMissed] = useState(() => missedDecision(linked));
    const [activeId, setActiveId] = useState(() =>
        decisionToOpen(withLinkedRow(decisions, shownDecision(linked)), selectedId),
    );
    // Decisions answered in this session keep their detail (and the line
    // saying what happened to the work) after they leave the open queue, and
    // so does one whose answer was taken back, until the queue has it again.
    const [answered, setAnswered] = useState<Record<string, InboxDecision>>({});
    const [outcomes, setOutcomes] = useState<Record<string, DecisionOutcomeKey>>({});
    const [announcement, setAnnouncement] = useState('');
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [search, setSearch] = useState(filters.q ?? '');
    const [lastKnownOpen, setLastKnownOpen] = useState<number | null>(null);
    const [archivingId, setArchivingId] = useState<string | null>(null);
    const [isAnswering, setIsAnswering] = useState(false);
    const [isArchiveAllOpen, setIsArchiveAllOpen] = useState(false);
    // What to show once the decision being archived has left the list, whether
    // the answer or the page the server read again gets here first.
    const nextActiveIdRef = useRef<string | null>(null);
    // A card that leaves takes the keyboard focus with it: hand it to the next.
    const refocusListRef = useRef(false);
    const sendingRef = useRef(false);
    const listRef = useRef<HTMLUListElement>(null);
    // The rows on screen now, for an answer that arrives after they changed.
    const rowsRef = useRef(rows);
    // Bumped whenever the server hands down a fresh first page, so a "Load
    // more" page requested against the previous list is recognised as stale.
    const listGenerationRef = useRef(0);
    // The link last followed: a new one opens its decision, a re-read keeps the one on screen.
    const followedLinkRef = useRef(selectedId);
    // Archived or restored here: a link to one of these has done its work.
    const doneIdsRef = useRef(new Set<string>());
    // Which list the rows belong to: only a re-read of the same one keeps what was loaded below.
    // `null` starts over: a decision came back or many left, so nobody knows what stands below.
    const listKeyRef = useRef<string | null>(buildDecisionsHref(filters));
    // The on-screen decision the read flip was last sent for.
    const markedReadRef = useRef<string | null>(null);

    useEffect(() => {
        listGenerationRef.current += 1;
        const listKey = buildDecisionsHref(filters);
        const isSameList = listKey === listKeyRef.current;
        listKeyRef.current = listKey;

        const canHoldMore = isSameList && nextCursor !== null;
        const loadedBelow = canHoldMore ? rowsBelowFirstPage(decisions, rowsRef.current) : [];
        const below = loadedBelow.filter((row) => row.status === filters.tab);
        const nextRows = [...decisions, ...below];

        const isNewLink = selectedId !== followedLinkRef.current;
        followedLinkRef.current = selectedId;
        if (selectedId && isNewLink) doneIdsRef.current.delete(selectedId);
        const isLinkDone = selectedId !== undefined && doneIdsRef.current.has(selectedId);
        const openLink = isLinkDone ? null : linked;
        const openLinkId = isLinkDone ? undefined : selectedId;
        const heldLinkedRow = linkedRow?.id === openLinkId ? linkedRow : null;
        // A read that failed says nothing about the decision on screen: it stays.
        const isUnread = openLink?.state === 'failed' && heldLinkedRow !== null;
        const nextLinkedRow = isUnread ? heldLinkedRow : shownDecision(openLink);

        setRows(nextRows);
        setLinkedRow(nextLinkedRow);
        setMissed(missedDecision(openLink));
        setRowTotal(total);
        // Rows that stay end where "Load more" stopped, so it goes on from there. After the last
        // page a new decision ranks below them: "Load more" reads again from the first page on.
        const lacksRows = nextRows.length < total;
        setCursor((current) => {
            const goesOn = below.length > 0 && (current !== null || !lacksRows);
            return goesOn ? current : nextCursor;
        });

        const nextListed = withLinkedRow(nextRows, nextLinkedRow);
        const isListed = (id: string) => nextListed.some((row) => row.id === id);
        if (openLinkId && isNewLink) {
            setActiveId(decisionToOpen(nextListed, openLinkId));
            return;
        }
        setActiveId((current) => {
            if (current && (isListed(current) || answered[current])) return current;
            const next = nextListed.find((row) => row.id === nextActiveIdRef.current);
            if (next) return next.id;
            // Nothing else was chosen since the link was followed: it still opens its own or none.
            const isOnTheLink = current === null || current === openLinkId;
            if (isOnTheLink) return decisionToOpen(nextListed, openLinkId);
            return nextListed[0]?.id ?? null;
        });
        // `answered` and `linkedRow` are read, not tracked: a re-sync must not be re-run by
        // the answer that caused it. `filters` only changes together with the rows.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [decisions, total, nextCursor, selectedId, linked]);

    useEffect(() => {
        rowsRef.current = rows;
    }, [rows]);

    useEffect(() => {
        setHeaderCounts(counts);
    }, [counts]);

    useEffect(() => {
        setSearch(filters.q ?? '');
    }, [filters.q]);

    useEffect(() => {
        if (headerCounts) writeLastKnownOpen(headerCounts.open);
    }, [headerCounts]);

    useEffect(() => {
        if (loadError) setLastKnownOpen(readLastKnownOpen());
    }, [loadError]);

    // Counts-only refresh: every 30 s while visible, once on becoming
    // visible again, never while hidden or while an answer is in flight.
    useEffect(() => {
        let cancelled = false;
        const refresh = async () => {
            if (sendingRef.current || document.visibilityState !== 'visible') return;
            const next = await getInboxDecisionCountsAction();
            if (!cancelled && next) setHeaderCounts(next);
        };
        const timer = setInterval(() => void refresh(), INBOX_POLL_INTERVAL_MS);
        const onVisibility = () => {
            if (document.visibilityState === 'visible') void refresh();
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            cancelled = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, []);

    const listed = useMemo(() => withLinkedRow(rows, linkedRow), [rows, linkedRow]);
    const active = useMemo(
        () =>
            listed.find((row) => row.id === activeId) ??
            (activeId ? answered[activeId] : null) ??
            null,
        [listed, activeId, answered],
    );
    const activeIndex = listed.findIndex((row) => row.id === activeId);
    const position = rows.findIndex((row) => row.id === activeId) + 1;
    const activeUnreadId = active?.unread ? active.id : null;

    // Opening is looking, whatever put the decision on screen: the first
    // row, a deep link, the walker or a click. The read flip also records
    // the first view server-side. It is sent once each time a decision
    // comes on screen, never again while it stays there.
    useEffect(() => {
        if (activeId !== markedReadRef.current) markedReadRef.current = null;
    }, [activeId]);

    useEffect(() => {
        if (!activeUnreadId || markedReadRef.current === activeUnreadId) return;
        markedReadRef.current = activeUnreadId;
        setRows((prev) =>
            prev.map((candidate) =>
                candidate.id === activeUnreadId ? { ...candidate, unread: false } : candidate,
            ),
        );
        setLinkedRow((prev) => (prev?.id === activeUnreadId ? { ...prev, unread: false } : prev));
        void setInboxItemReadAction(activeUnreadId, false).catch(() => undefined);
    }, [activeUnreadId]);

    const navigate = useCallback(
        (next: Partial<InboxDecisionFilters>) => {
            router.push(buildDecisionsHref({ ...filters, ...next }));
        },
        [filters, router],
    );

    const select = useCallback((row: InboxDecision) => {
        setActiveId(row.id);
        // Keep the selection linkable without refetching the page.
        try {
            const url = new URL(window.location.href);
            url.searchParams.set('id', row.id);
            window.history.replaceState(window.history.state, '', url.toString());
        } catch {
            // A URL the browser will not rewrite is not worth failing a click.
        }
        // The read flip follows from the selection (the effect above).
    }, []);

    const moveBy = useCallback(
        (step: number) => {
            if (listed.length === 0) return;
            const from = activeIndex === -1 ? (step > 0 ? -1 : listed.length) : activeIndex;
            const target = listed[from + step];
            if (target) select(target);
        },
        [activeIndex, listed, select],
    );

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            // The queue behind the confirmation must not move under it.
            if (isArchiveAllOpen) return;
            if (event.key === 'Escape') {
                listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
                return;
            }
            if (isTypingTarget(event.target)) return;
            if (event.key === 'j' || event.key === ']') {
                event.preventDefault();
                moveBy(1);
            } else if (event.key === 'k' || event.key === '[') {
                event.preventDefault();
                moveBy(-1);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isArchiveAllOpen, moveBy]);

    const handleSendingChange = useCallback((sending: boolean) => {
        sendingRef.current = sending;
        setIsAnswering(sending);
    }, []);

    // After an answer: re-read the header counts in the background. An
    // unknown result (or a failed call) keeps the counts already on screen.
    const refreshHeaderCounts = useCallback(async () => {
        try {
            const next = await getInboxDecisionCountsAction();
            if (next) setHeaderCounts(next);
        } catch {
            // Best-effort: the page refresh re-reads them anyway.
        }
    }, []);

    const keepOnScreen = useCallback(
        (item: InboxItem): InboxDecision | null => {
            const current = listed.find((row) => row.id === item.id) ?? answered[item.id];
            if (!current) return null;
            const merged: InboxDecision = { ...current, ...item, undo: item.undo ?? null };
            setAnswered((prev) => ({ ...prev, [merged.id]: merged }));
            setRows((prev) => prev.map((row) => (row.id === merged.id ? merged : row)));
            setLinkedRow((prev) => (prev?.id === merged.id ? merged : prev));
            return merged;
        },
        [answered, listed],
    );

    const handleReplied = useCallback(
        (outcome: InboxReplyOutcome) => {
            const key = decisionRestartKey(outcome);
            const current = keepOnScreen(outcome.item);
            setOutcomes((prev) => ({ ...prev, [outcome.item.id]: key }));
            const agentName = current?.decision.agentName ?? null;
            const sentence =
                key === 'resumed'
                    ? agentName
                        ? t('resolution.resumed', { agent: agentName })
                        : t('resolution.resumedUnnamed')
                    : t(`resolution.${key}`);
            setAnnouncement(sentence);
            if (key === 'failed') toast.error(sentence);
            else toast.success(sentence);
            void refreshHeaderCounts();
            router.refresh();
        },
        [keepOnScreen, refreshHeaderCounts, router, t],
    );

    const handleUndone = useCallback(
        ({ item }: InboxUndoOutcome) => {
            keepOnScreen(item);
            listKeyRef.current = null;
            // The line about the work restarting is no longer true.
            setOutcomes((prev) => {
                const next = { ...prev };
                delete next[item.id];
                return next;
            });
            const sentence = t('undo.done');
            setAnnouncement(sentence);
            toast.success(sentence);
            void refreshHeaderCounts();
            router.refresh();
        },
        [keepOnScreen, refreshHeaderCounts, router, t],
    );

    const leaveList = useCallback((id: string) => {
        const nextId = nextActiveIdRef.current;
        // The list read again after the change can be here first: its total is right already.
        const isStillListed = rowsRef.current.some((row) => row.id === id);
        if (isStillListed) setRowTotal((prev) => prev - 1);
        refocusListRef.current = true;
        doneIdsRef.current.add(id);
        setRows((prev) => prev.filter((row) => row.id !== id));
        setLinkedRow((prev) => (prev?.id === id ? null : prev));
        setActiveId((current) => (current === id ? nextId : current));
    }, []);

    useEffect(() => {
        if (!refocusListRef.current) return;
        refocusListRef.current = false;
        // Somebody who went on to write an answer keeps the cursor there.
        if (isTypingTarget(document.activeElement)) return;
        const current = listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
        current?.focus({ preventScroll: true });
    }, [rows]);

    const afterArchiving = useCallback(
        (sentence: string) => {
            setAnnouncement(sentence);
            toast.success(sentence);
            void refreshHeaderCounts();
            router.refresh();
        },
        [refreshHeaderCounts, router],
    );

    const handleSetArchived = useCallback(
        async (row: InboxDecision, archived: boolean) => {
            if (archivingId || sendingRef.current) return;
            setArchivingId(row.id);
            nextActiveIdRef.current = neighbourId(listed, row.id);
            try {
                const item = await setInboxItemArchivedAction(row.id, archived);
                leaveList(row.id);
                let sentence = t('archive.restored');
                if (archived) {
                    // Answered elsewhere since this list was read: it keeps that answer.
                    sentence = item.answeredAt
                        ? t('archive.allArchived', { count: 1 })
                        : t('archive.archived');
                }
                afterArchiving(sentence);
            } catch {
                toast.error(archived ? t('archive.archiveFailed') : t('archive.restoreFailed'));
            } finally {
                nextActiveIdRef.current = null;
                setArchivingId(null);
            }
        },
        [afterArchiving, archivingId, leaveList, listed, t],
    );

    const handleArchivedAll = useCallback(
        (result: InboxDecisionArchiveResult) => {
            const sentences = [t('archive.allArchived', { count: result.archived })];
            if (result.skipped > 0) {
                sentences.push(t('archive.allSkipped', { count: result.skipped }));
            }
            listKeyRef.current = null;
            afterArchiving(sentences.join(' '));
        },
        [afterArchiving, t],
    );

    const handleLoadMore = useCallback(async () => {
        if (isLoadingMore) return;
        const generation = listGenerationRef.current;
        // Rows on screen that this page brings once more, before it gets to a new one.
        const heldAgain = cursor === nextCursor ? rows.length - decisions.length : 0;
        const pageSize = INBOX_DECISION_PAGE_SIZE + Math.max(0, heldAgain);
        setIsLoadingMore(true);
        try {
            const page = await listInboxDecisionsAction(
                cursor === undefined
                    ? { ...filters, limit: INBOX_DECISION_PAGE_SIZE, offset: rows.length }
                    : {
                          ...filters,
                          limit: Math.min(INBOX_DECISION_MAX_LIMIT, pageSize),
                          ...(cursor ? { cursor } : {}),
                      },
            );
            // The server re-read the list while this page was on its way:
            // the page continues a list that is no longer on screen, and
            // appending it would leave a gap between the two.
            if (generation !== listGenerationRef.current) return;
            setRows((prev) => {
                const seen = new Set(prev.map((row) => row.id));
                return [...prev, ...page.data.filter((row) => !seen.has(row.id))];
            });
            setRowTotal(page.meta.total);
            if (cursor !== undefined) setCursor(page.meta.nextCursor ?? null);
        } catch {
            toast.error(t('loadMoreError'));
        } finally {
            setIsLoadingMore(false);
        }
    }, [cursor, decisions.length, filters, isLoadingMore, nextCursor, rows.length, t]);

    const handleSearch = useCallback(
        (event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const q = search.trim();
            navigate({ q: q || undefined });
        },
        [navigate, search],
    );

    const filtered = hasDecisionFilters(filters);
    const remaining = Math.max(0, rowTotal - rows.length);
    // With a cursor the server says whether more follows; the count only
    // labels the button (it can lag the live queue by a row or two).
    const canLoadMore = cursor === undefined ? remaining > 0 : cursor !== null;
    const isOpenTab = filters.tab === 'open';
    const canArchiveAll = isOpenTab && !loadError && rowTotal > 0;
    // One change at a time: a click that would be dropped is not offered.
    const isBusy = archivingId !== null || isAnswering;
    const linkedOnTopId = listed.length > rows.length ? linkedRow?.id : null;

    return (
        <div className="p-4 sm:p-6 lg:p-8" data-testid="inbox-page">
            <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-xl font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-1">
                        {t('subtitle')}
                    </p>
                </div>
                {headerCounts && (
                    <div
                        className="flex shrink-0 items-center gap-2 text-xs font-medium"
                        data-testid="decisions-counts"
                    >
                        <span
                            className="rounded-full bg-blue-600 px-2.5 py-1 text-white"
                            data-testid="decisions-open-count"
                        >
                            {t('counts.open', { count: headerCounts.open })}
                        </span>
                        {headerCounts.blocking > 0 && (
                            <span
                                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
                                data-testid="decisions-blocking-count"
                            >
                                <PauseCircle className="w-3.5 h-3.5" />
                                {t('counts.blocking', { count: headerCounts.blocking })}
                            </span>
                        )}
                    </div>
                )}
            </header>

            <InboxTabs view="decisions" />

            <div className="mb-4 flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1" role="tablist" aria-label={t('title')}>
                    {DECISION_TABS.map((tab) => (
                        <Button
                            key={tab}
                            href={buildDecisionsHref({ ...filters, tab })}
                            variant={filters.tab === tab ? 'primary' : 'ghost'}
                            size="sm"
                            role="tab"
                            aria-selected={filters.tab === tab}
                            data-testid={`decisions-tab-${tab}`}
                        >
                            {t(`tabs.${tab}`)}
                        </Button>
                    ))}
                </div>

                <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={handleSearch}
                    aria-label={t('filters.label')}
                >
                    <label className="sr-only" htmlFor="decisions-kind">
                        {t('filters.kind')}
                    </label>
                    <select
                        id="decisions-kind"
                        value={filters.kind ?? ''}
                        onChange={(event) =>
                            navigate({
                                kind:
                                    (event.target.value as InboxDecisionFilters['kind']) ||
                                    undefined,
                            })
                        }
                        className="h-8 rounded-md border border-border dark:border-border-dark bg-transparent px-2 text-sm text-text dark:text-text-dark"
                        data-testid="decisions-filter-kind"
                    >
                        <option value="">{t('filters.allKinds')}</option>
                        {INBOX_DECISION_KINDS.map((kind) => (
                            <option key={kind} value={kind}>
                                {tInbox(`kind.${kind}`)}
                            </option>
                        ))}
                    </select>
                    <div className="relative">
                        <Search className="pointer-events-none absolute start-2 top-1/2 w-3.5 h-3.5 -translate-y-1/2 text-text-secondary dark:text-text-secondary-dark" />
                        <input
                            type="search"
                            value={search}
                            maxLength={200}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder={t('filters.search')}
                            aria-label={t('filters.search')}
                            className="h-8 w-52 rounded-md border border-border dark:border-border-dark bg-transparent ps-7 pe-2 text-sm text-text dark:text-text-dark"
                            data-testid="decisions-filter-search"
                        />
                    </div>
                    {(['agentId', 'taskId', 'missionId'] as const).map((key) =>
                        filters[key] ? (
                            <button
                                key={key}
                                type="button"
                                onClick={() => navigate({ [key]: undefined })}
                                className="inline-flex items-center gap-1 rounded-full border border-border dark:border-border-dark px-2 py-0.5 text-xs text-text dark:text-text-dark hover:bg-surface-secondary dark:hover:bg-white/6"
                                aria-label={`${t(`filters.${key}`)} — ${t('filters.remove')}`}
                                data-testid={`decisions-filter-chip-${key}`}
                            >
                                {t(`filters.${key}`)}
                                <X className="w-3 h-3" />
                            </button>
                        ) : null,
                    )}
                    {filtered && (
                        <Link
                            href={buildDecisionsHref({ tab: filters.tab })}
                            className="text-xs font-medium text-primary hover:underline"
                            data-testid="decisions-clear-filters"
                        >
                            {t('filters.clear')}
                        </Link>
                    )}
                </form>

                {canArchiveAll && (
                    <Button
                        variant="secondary"
                        size="sm"
                        className="ms-auto"
                        onClick={() => setIsArchiveAllOpen(true)}
                        data-testid="decisions-archive-all"
                    >
                        <Archive className="w-4 h-4" />
                        {t('archive.all')}
                    </Button>
                )}
            </div>

            {isArchiveAllOpen && (
                <InboxArchiveAllDialog
                    filters={filters}
                    onClose={() => setIsArchiveAllOpen(false)}
                    onArchived={handleArchivedAll}
                />
            )}

            <p aria-live="polite" className="sr-only" data-testid="decisions-live-region">
                {announcement}
            </p>

            {loadError ? (
                <DecisionsErrorState
                    lastKnownOpen={lastKnownOpen}
                    onRetry={() => router.refresh()}
                />
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] gap-4">
                    <div className="space-y-3">
                        <ul
                            ref={listRef}
                            className="rounded-xl border border-border dark:border-border-dark divide-y divide-border dark:divide-border-dark overflow-hidden"
                            data-testid="decisions-list"
                        >
                            {listed.length === 0 && (
                                <li>
                                    <DecisionsEmptyState
                                        tab={filters.tab}
                                        filtered={filtered}
                                        lastRaisedAt={headerCounts?.lastRaisedAt ?? null}
                                    />
                                </li>
                            )}
                            {listed.map((row) => (
                                <li key={row.id} className="relative">
                                    <DecisionCard
                                        decision={row}
                                        active={row.id === activeId}
                                        isFromLink={row.id === linkedOnTopId}
                                        onSelect={select}
                                    />
                                    <DecisionCardAction
                                        decision={row}
                                        busy={row.id === archivingId}
                                        blocked={isBusy}
                                        onSetArchived={handleSetArchived}
                                    />
                                </li>
                            ))}
                        </ul>
                        {canLoadMore && (
                            <Button
                                variant="secondary"
                                size="sm"
                                fullWidth
                                onClick={() => void handleLoadMore()}
                                disabled={isLoadingMore}
                                data-testid="decisions-load-more"
                            >
                                {isLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                                {t('loadMore', {
                                    count: Math.min(
                                        INBOX_DECISION_PAGE_SIZE,
                                        Math.max(1, remaining),
                                    ),
                                })}
                            </Button>
                        )}
                        {listed.length > 1 && (
                            <p className="text-[11px] text-text-secondary dark:text-text-secondary-dark">
                                {t('detail.keyboardHint')}
                            </p>
                        )}
                    </div>

                    <section
                        className={cn(
                            'rounded-xl border border-border dark:border-border-dark p-5 min-h-[20rem]',
                            selectedId && 'max-lg:order-first',
                        )}
                        data-testid="inbox-detail"
                    >
                        {!active && missed ? (
                            <MissedDecision linked={missed} onRetry={() => router.refresh()} />
                        ) : !active ? (
                            <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                                {t('detail.none')}
                            </p>
                        ) : (
                            <InboxDecisionDetail
                                decision={active}
                                position={position === 0 ? null : position}
                                total={rowTotal}
                                outcome={outcomes[active.id] ?? null}
                                onPrevious={activeIndex > 0 ? () => moveBy(-1) : null}
                                onNext={
                                    activeIndex === -1
                                        ? listed[0]
                                            ? () => select(listed[0])
                                            : null
                                        : activeIndex < listed.length - 1
                                          ? () => moveBy(1)
                                          : null
                                }
                                onSendingChange={handleSendingChange}
                                onReplied={handleReplied}
                                onUndone={handleUndone}
                                archiving={active.id === archivingId}
                                archiveBlocked={isBusy}
                                onSetArchived={handleSetArchived}
                            />
                        )}
                    </section>
                </div>
            )}
        </div>
    );
}

/** One row of the queue. */
function DecisionCard({
    decision,
    active,
    isFromLink,
    onSelect,
}: {
    decision: InboxDecision;
    active: boolean;
    isFromLink: boolean;
    onSelect: (row: InboxDecision) => void;
}) {
    const t = useTranslations('dashboard.inbox.decisions');
    const tInbox = useTranslations('dashboard.inbox');
    const context = decision.decision;
    const confidence = decisionConfidencePercent(context.confidence);
    const byline = [context.agentName, context.taskTitle].filter(Boolean).join(' · ');

    return (
        <button
            type="button"
            onClick={() => onSelect(decision)}
            aria-current={active}
            data-testid="decision-row"
            data-blocking={context.blocking ? 'true' : 'false'}
            className={cn(
                'w-full text-start px-4 py-3 pe-11 transition-colors',
                active
                    ? 'bg-surface-secondary dark:bg-card-secondary-dark'
                    : 'hover:bg-surface-secondary dark:hover:bg-card-primary-dark',
            )}
        >
            <div className="flex items-center gap-2 min-w-0">
                {decision.unread && (
                    <span
                        className="shrink-0 w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400"
                        aria-label={tInbox('unreadDot')}
                    />
                )}
                <span
                    dir="auto"
                    className={cn(
                        'truncate text-sm',
                        decision.unread
                            ? 'font-semibold text-text dark:text-text-dark'
                            : 'text-text dark:text-text-secondary-dark',
                    )}
                >
                    {decision.title}
                </span>
            </div>
            {byline && (
                <p
                    dir="auto"
                    className="mt-1 truncate text-xs text-text-secondary dark:text-text-secondary-dark"
                >
                    {byline}
                </p>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary dark:text-text-secondary-dark">
                <span className="rounded-full border border-border/60 dark:border-white/10 px-1.5 py-0.5">
                    {tInbox(`kind.${decision.kind}`)}
                </span>
                {context.blocking && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200">
                        <PauseCircle className="w-3 h-3" />
                        {t('card.blocking')}
                    </span>
                )}
                <span>
                    {confidence === null
                        ? t('card.notScored')
                        : t('card.confidence', { percent: confidence })}
                </span>
                {context.dormant && <span>{t('card.dormant')}</span>}
                <ShowDateTime value={decision.createdAt} />
            </div>
            {decision.archivedReason === 'source-gone' && (
                <p
                    className="mt-1.5 text-[11px] text-text-secondary dark:text-text-secondary-dark"
                    data-testid="decision-row-archived-reason"
                >
                    {t('archive.sourceGone')}
                </p>
            )}
            {isFromLink && <InboxLinkMark />}
        </button>
    );
}

/** Archive on an open card, Restore on an archived one; an answered card has neither. */
function DecisionCardAction({
    decision,
    busy,
    blocked,
    onSetArchived,
}: {
    decision: InboxDecision;
    busy: boolean;
    blocked: boolean;
    onSetArchived: (row: InboxDecision, archived: boolean) => void;
}) {
    const t = useTranslations('dashboard.inbox.decisions');
    if (decision.status === 'answered') return null;

    const isArchived = decision.status === 'archived';
    const label = isArchived ? t('archive.restore') : t('archive.archive');
    const Icon = isArchived ? ArchiveRestore : Archive;
    return (
        <Button
            variant="ghost"
            size="icon"
            className="absolute top-2 end-1.5 text-text-secondary dark:text-text-secondary-dark"
            onClick={() => onSetArchived(decision, !isArchived)}
            loading={busy}
            disabled={blocked}
            title={label}
            aria-label={`${label}: ${decision.title}`}
            data-testid={isArchived ? 'decision-row-restore' : 'decision-row-archive'}
        >
            {!busy && <Icon className="w-4 h-4" />}
        </Button>
    );
}

/** The four ways an empty list can be honest. */
function DecisionsEmptyState({
    tab,
    filtered,
    lastRaisedAt,
}: {
    tab: InboxDecisionTab;
    filtered: boolean;
    lastRaisedAt: string | null;
}) {
    const t = useTranslations('dashboard.inbox.decisions');
    const box = 'p-8 text-center text-sm text-text-secondary dark:text-text-secondary-dark';

    if (filtered) {
        return (
            <div className={box} data-testid="decisions-empty-filtered">
                {t('empty.filteredTitle')}
            </div>
        );
    }
    if (tab === 'answered') {
        return (
            <div className={box} data-testid="decisions-empty-answered">
                {t('empty.answeredTitle')}
            </div>
        );
    }
    if (tab === 'archived') {
        return (
            <div className={box} data-testid="decisions-empty-archived">
                {t('empty.archivedTitle')}
            </div>
        );
    }

    const state = decisionEmptyState(lastRaisedAt);
    if (state.kind === 'first-run') {
        return (
            <div className={cn(box, 'space-y-2')} data-testid="decisions-empty-first-run">
                <p className="font-medium text-text dark:text-text-dark">
                    {t('empty.firstRunTitle')}
                </p>
                <p>{t('empty.firstRunBody')}</p>
                <p>{t('empty.firstRunHint')}</p>
                <Link
                    href={ROUTES.DASHBOARD_AGENTS}
                    className="inline-block text-xs font-medium text-primary hover:underline"
                >
                    {t('empty.openAgents')}
                </Link>
            </div>
        );
    }
    return (
        <div className={cn(box, 'space-y-2')} data-testid={`decisions-empty-${state.kind}`}>
            <CheckCircle2 className="mx-auto w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            <p className="font-medium text-text dark:text-text-dark">{t('empty.quietTitle')}</p>
            {state.kind === 'quiet' && (
                <>
                    <p>{t('empty.quietBody')}</p>
                    <Link
                        href={ROUTES.DASHBOARD_ACTIVITY}
                        className="inline-block text-xs font-medium text-primary hover:underline"
                    >
                        {t('empty.reviewActivity')}
                    </Link>
                    <p className="text-xs">{t('empty.quietFootnote', { days: state.days })}</p>
                </>
            )}
        </div>
    );
}

/** A failed read. Deliberately never an empty queue. */
function DecisionsErrorState({
    lastKnownOpen,
    onRetry,
}: {
    lastKnownOpen: number | null;
    onRetry: () => void;
}) {
    const t = useTranslations('dashboard.inbox.decisions');
    return (
        <div
            className="rounded-xl border border-red-200 dark:border-red-500/25 bg-red-50 dark:bg-red-500/10 p-8 text-center text-sm text-red-800 dark:text-red-300 space-y-2"
            role="alert"
            data-testid="decisions-error"
        >
            <AlertTriangle className="mx-auto w-6 h-6" />
            <p className="font-medium">{t('error.title')}</p>
            <p>{t('error.body')}</p>
            <Button variant="secondary" size="sm" onClick={onRetry} data-testid="decisions-retry">
                {t('error.retry')}
            </Button>
            {lastKnownOpen !== null && (
                <p className="text-xs" data-testid="decisions-last-known">
                    {t('error.lastKnown', { count: lastKnownOpen })}
                </p>
            )}
        </div>
    );
}
