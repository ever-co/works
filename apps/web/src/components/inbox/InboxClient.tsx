'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Archive,
    ArchiveRestore,
    AtSign,
    Bot,
    CircleAlert,
    ClipboardCheck,
    Inbox as InboxIcon,
    ListChecks,
    Mail,
    MailOpen,
    MessageSquareMore,
    MoreVertical,
    ShieldQuestion,
    Trash2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ShowDateTime } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';
import { refreshWhenServerAnswers } from '@/lib/utils/refresh-when-server-answers';
import {
    INBOX_POLL_INTERVAL_MS,
    INBOX_ROUTED_MESSAGE_KEY,
    buildDecisionsHref,
    isAwaitingReply,
    isInboxDecisionKind,
    type InboxItem,
    type InboxItemKind,
    type InboxReplyOutcome,
    type InboxUndoOutcome,
    type LinkedMessage,
    type MissedMessageLink,
} from '@/lib/api/inbox.shared';
import {
    deleteInboxItemAction,
    setInboxItemArchivedAction,
    setInboxItemReadAction,
} from '@/app/actions/dashboard/inbox';
import { InboxAnswerSummary } from './InboxAnswerSummary';
import { InboxAnswerUndo } from './InboxAnswerUndo';
import { InboxFleetSource } from './InboxFleetSource';
import { InboxEmailHeader, InboxIntegrationSource } from './InboxIntegrationSource';
import { InboxLinkMark, MissedMessage } from './InboxLinkedNotice';
import { InboxSessionSource } from './InboxSessionSource';
import { InboxReplyComposer } from './InboxReplyComposer';
import { InboxSourceFilter, InboxTabs, type InboxView } from './InboxTabs';
import { InboxWithdrawnAnswers } from './InboxWithdrawnAnswers';

export type { InboxView };

interface InboxClientProps {
    items: InboxItem[];
    unreadCount: number;
    view: InboxView;
    /** From `?source=fleet` — only fleet-run messages (self-build slice AU). */
    fleetOnly?: boolean;
    /** From `?id=` — the deep link a notification's "Open inbox" lands on. */
    selectedId?: string;
    /** That message, or why there is none, when `items` does not hold it. */
    linked?: LinkedMessage | null;
    loadError?: string | null;
}

const KIND_ICON: Record<InboxItemKind, typeof Bot> = {
    question: Bot,
    approval: ShieldQuestion,
    escalation: CircleAlert,
    notice: InboxIcon,
    // Integration inbox push — kinds another product's Inbox has.
    mention: AtSign,
    assignment: ClipboardCheck,
    email: Mail,
    other: MessageSquareMore,
};

const NEUTRAL_BADGE =
    'bg-surface-secondary text-text-secondary dark:bg-white/6 dark:text-text-secondary-dark border-border/50 dark:border-white/10';

const KIND_BADGE: Record<InboxItemKind, string> = {
    question:
        'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300 border-blue-200 dark:border-blue-500/25',
    approval:
        'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 border-amber-200 dark:border-amber-500/25',
    escalation:
        'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300 border-red-200 dark:border-red-500/25',
    notice: NEUTRAL_BADGE,
    mention:
        'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/25',
    assignment:
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/25',
    email: NEUTRAL_BADGE,
    other: NEUTRAL_BADGE,
};

/** First ~140 characters of the body, on one line — the list preview. */
function snippet(body: string): string {
    const flat = body.replace(/\s+/g, ' ').trim();
    return flat.length > 140 ? `${flat.slice(0, 139)}…` : flat;
}

function shownMessage(linked: LinkedMessage | null | undefined): InboxItem | null {
    return linked?.state === 'shown' ? linked.item : null;
}

function missedMessage(linked: LinkedMessage | null | undefined): MissedMessageLink | null {
    if (!linked || linked.state === 'shown') return null;
    return linked;
}

/** The linked message on top, for as long as the rows below do not hold it themselves. */
function withLinkedItem(rows: InboxItem[], linkedItem: InboxItem | null): InboxItem[] {
    if (!linkedItem || rows.some((row) => row.id === linkedItem.id)) return rows;
    return [linkedItem, ...rows];
}

/** A link opens its own message or none. */
function messageToOpen(rows: readonly InboxItem[], selectedId?: string): string | null {
    if (!selectedId) return rows[0]?.id ?? null;
    return rows.some((row) => row.id === selectedId) ? selectedId : null;
}

/**
 * Inbox (operator message center) — the whole `/inbox` surface.
 *
 * Two panes: the message list (Active / Archived) and the detail with
 * the reply box. One client component rather than three because every
 * interaction crosses the boundary — archiving from a row has to drop it
 * out of the list AND clear the detail if that row was open.
 *
 * Server state is authoritative: each mutation calls its server action
 * (which revalidates the page) and then `router.refresh()`. Local state
 * exists only so the row updates in the same frame as the click. A 30s
 * poll — the notification bell's cadence — pulls in messages that
 * arrived while the tab sat open, and is paused while a reply is in
 * flight so a refresh cannot yank the textarea out from under the human.
 */
export function InboxClient({
    items,
    unreadCount,
    view,
    fleetOnly = false,
    selectedId,
    linked,
    loadError,
}: InboxClientProps) {
    const t = useTranslations('dashboard.inbox');
    const router = useRouter();

    const [rows, setRows] = useState<InboxItem[]>(items);
    const [linkedItem, setLinkedItem] = useState(() => shownMessage(linked));
    const [missed, setMissed] = useState(() => missedMessage(linked));
    const [activeId, setActiveId] = useState(() =>
        messageToOpen(withLinkedItem(items, shownMessage(linked)), selectedId),
    );
    const [busyRowId, setBusyRowId] = useState<string | null>(null);
    const sendingRef = useRef(false);
    // The link last followed: a new one opens its message, a re-read keeps the one on screen.
    const followedLinkRef = useRef(selectedId);
    // Archived, restored or deleted here: a link to one of these has done its work.
    const doneIdsRef = useRef(new Set<string>());

    // The server is the source of truth for the list; re-sync whenever a
    // refresh (poll, revalidate, tab switch) delivers new rows, and keep
    // the open message selected if it survived.
    useEffect(() => {
        const isNewLink = selectedId !== followedLinkRef.current;
        followedLinkRef.current = selectedId;
        if (selectedId && isNewLink) doneIdsRef.current.delete(selectedId);
        const isLinkDone = selectedId !== undefined && doneIdsRef.current.has(selectedId);
        const openLink = isLinkDone ? null : linked;
        const openLinkId = isLinkDone ? undefined : selectedId;
        const heldLinkedItem = linkedItem?.id === openLinkId ? linkedItem : null;
        // A read that failed says nothing about the message on screen: it stays, with the reply
        // somebody is writing to it.
        const isUnread = openLink?.state === 'failed' && heldLinkedItem !== null;
        const nextLinkedItem = isUnread ? heldLinkedItem : shownMessage(openLink);
        const nextListed = withLinkedItem(items, nextLinkedItem);

        setRows(items);
        setLinkedItem(nextLinkedItem);
        setMissed(missedMessage(openLink));
        if (openLinkId && isNewLink) {
            setActiveId(messageToOpen(nextListed, openLinkId));
            return;
        }
        setActiveId((current) => {
            if (current && nextListed.some((item) => item.id === current)) return current;
            // Nothing else was chosen since the link was followed: it still opens its own or none.
            const isOnTheLink = current === null || current === openLinkId;
            if (isOnTheLink) return messageToOpen(nextListed, openLinkId);
            return nextListed[0]?.id ?? null;
        });
        // `linkedItem` is read, not tracked: only a new answer of the server re-syncs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [items, selectedId, linked]);

    const listed = useMemo(() => withLinkedItem(rows, linkedItem), [rows, linkedItem]);
    const active = useMemo(
        () => listed.find((item) => item.id === activeId) ?? null,
        [listed, activeId],
    );
    const linkedOnTopId = listed.length > rows.length ? linkedItem?.id : null;

    /** The same change on the row and on the linked message above the list. */
    const changeItem = useCallback((id: string, change: (item: InboxItem) => InboxItem) => {
        setRows((prev) => prev.map((item) => (item.id === id ? change(item) : item)));
        setLinkedItem((prev) => (prev?.id === id ? change(prev) : prev));
    }, []);

    const takeOut = useCallback((id: string) => {
        doneIdsRef.current.add(id);
        setRows((prev) => prev.filter((row) => row.id !== id));
        setLinkedItem((prev) => (prev?.id === id ? null : prev));
    }, []);

    // The composer resets itself whenever a different message is opened
    // (it is keyed by the item) — carrying half-typed text into someone
    // else's question is the one mistake this surface must not make.

    useEffect(() => {
        const timer = setInterval(() => {
            void refreshWhenServerAnswers(() => {
                if (sendingRef.current) return;
                router.refresh();
            });
        }, INBOX_POLL_INTERVAL_MS);
        return () => clearInterval(timer);
    }, [router]);

    const markRead = useCallback(
        async (id: string) => {
            changeItem(id, (item) => ({ ...item, unread: false }));
            try {
                await setInboxItemReadAction(id, false);
            } catch {
                // A failed read-flip is cosmetic; the next poll re-syncs.
            }
        },
        [changeItem],
    );

    const handleOpen = useCallback(
        (item: InboxItem) => {
            setActiveId(item.id);
            if (item.unread) void markRead(item.id);
        },
        [markRead],
    );

    const handleToggleRead = useCallback(
        async (item: InboxItem) => {
            const next = !item.unread;
            changeItem(item.id, (row) => ({ ...row, unread: next }));
            try {
                await setInboxItemReadAction(item.id, next);
                router.refresh();
            } catch {
                toast.error(t('toast.error'));
                router.refresh();
            }
        },
        [changeItem, router, t],
    );

    const handleArchive = useCallback(
        async (item: InboxItem, archived: boolean) => {
            setBusyRowId(item.id);
            // The row leaves whichever tab is open either way: archiving
            // drops it out of Active, restoring drops it out of Archived.
            takeOut(item.id);
            try {
                await setInboxItemArchivedAction(item.id, archived);
                toast.success(archived ? t('toast.archived') : t('toast.unarchived'));
                router.refresh();
            } catch {
                toast.error(t('toast.error'));
                doneIdsRef.current.delete(item.id);
                router.refresh();
            } finally {
                setBusyRowId(null);
            }
        },
        [router, t, takeOut],
    );

    const handleDelete = useCallback(
        async (item: InboxItem) => {
            setBusyRowId(item.id);
            takeOut(item.id);
            try {
                await deleteInboxItemAction(item.id);
                toast.success(t('toast.deleted'));
                router.refresh();
            } catch {
                toast.error(t('toast.error'));
                doneIdsRef.current.delete(item.id);
                router.refresh();
            } finally {
                setBusyRowId(null);
            }
        },
        [router, t, takeOut],
    );

    const handleSendingChange = useCallback((sending: boolean) => {
        sendingRef.current = sending;
    }, []);

    const handleReplied = useCallback(
        (outcome: InboxReplyOutcome) => {
            changeItem(outcome.item.id, () => outcome.item);
            toast.success(
                t(INBOX_ROUTED_MESSAGE_KEY[outcome.routed] ?? INBOX_ROUTED_MESSAGE_KEY.none),
            );
            router.refresh();
        },
        [changeItem, router, t],
    );

    const handleUndone = useCallback(
        ({ item }: InboxUndoOutcome) => {
            changeItem(item.id, () => item);
            toast.success(t('decisions.undo.done'));
            router.refresh();
        },
        [changeItem, router, t],
    );

    return (
        <div className="p-4 sm:p-6 lg:p-8" data-testid="inbox-page">
            <header className="mb-6 flex items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-xl font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-1">
                        {t('subtitle')}
                    </p>
                </div>
                {unreadCount > 0 && (
                    <span
                        className="shrink-0 rounded-full bg-blue-600 text-white text-xs font-medium px-2.5 py-1"
                        data-testid="inbox-unread-count"
                    >
                        {t('unreadCount', { count: unreadCount })}
                    </span>
                )}
            </header>

            <InboxTabs view={view} fleetOnly={fleetOnly} />
            {view !== 'decisions' && <InboxSourceFilter view={view} fleetOnly={fleetOnly} />}

            {loadError && (
                <div className="mb-4 rounded-lg border border-red-200 dark:border-red-500/25 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-800 dark:text-red-300">
                    {loadError}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] gap-4">
                <ul
                    className="rounded-xl border border-border dark:border-border-dark divide-y divide-border dark:divide-border-dark overflow-hidden"
                    data-testid="inbox-list"
                >
                    {listed.length === 0 && (
                        <li className="p-8 text-center text-sm text-text-secondary dark:text-text-secondary-dark">
                            {fleetOnly
                                ? t('sourceFilter.empty')
                                : view === 'archived'
                                  ? t('empty.archived')
                                  : t('empty.active')}
                        </li>
                    )}
                    {listed.map((item) => {
                        const Icon = KIND_ICON[item.kind];
                        const isArchived = item.status === 'archived';
                        return (
                            <li key={item.id} className="relative">
                                <button
                                    type="button"
                                    onClick={() => handleOpen(item)}
                                    disabled={busyRowId === item.id}
                                    aria-current={item.id === activeId}
                                    data-testid="inbox-row"
                                    className={cn(
                                        'w-full text-start px-4 py-3 pe-10 transition-colors',
                                        item.id === activeId
                                            ? 'bg-surface-secondary dark:bg-card-secondary-dark'
                                            : 'hover:bg-surface-secondary dark:hover:bg-card-primary-dark',
                                    )}
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        {item.unread && (
                                            <span
                                                className="shrink-0 w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400"
                                                aria-label={t('unreadDot')}
                                            />
                                        )}
                                        <Icon className="shrink-0 w-4 h-4 text-text-secondary dark:text-text-secondary-dark" />
                                        <span
                                            dir="auto"
                                            className={cn(
                                                'truncate text-sm',
                                                item.unread
                                                    ? 'font-semibold text-text dark:text-text-dark'
                                                    : 'text-text dark:text-text-secondary-dark',
                                            )}
                                        >
                                            {item.title}
                                        </span>
                                    </div>
                                    <p
                                        dir="auto"
                                        className="mt-1 text-xs text-text-secondary dark:text-text-secondary-dark line-clamp-2"
                                    >
                                        {snippet(item.body)}
                                    </p>
                                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-text-secondary dark:text-text-secondary-dark">
                                        <span
                                            className={cn(
                                                'rounded-full border px-1.5 py-0.5',
                                                KIND_BADGE[item.kind],
                                            )}
                                        >
                                            {t(`kind.${item.kind}`)}
                                        </span>
                                        {/* Slice Q — "From your fleet" chip on a question
                                            a run on the owner's own machine asked. */}
                                        <InboxFleetSource item={item} compact />
                                        <InboxSessionSource item={item} compact />
                                        {/* Integration inbox push — "Ever Gauzy" on an
                                            item another product filed. */}
                                        <InboxIntegrationSource item={item} compact />
                                        <ShowDateTime value={item.createdAt} />
                                    </div>
                                    {item.id === linkedOnTopId && <InboxLinkMark />}
                                </button>
                                <div className="absolute top-2 end-1">
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <button
                                                type="button"
                                                aria-label={t('rowMenu.label')}
                                                data-testid="inbox-row-menu"
                                                className="p-1.5 rounded-md text-text-secondary dark:text-text-secondary-dark hover:bg-surface-tertiary dark:hover:bg-white/6"
                                            >
                                                <MoreVertical className="w-4 h-4" />
                                            </button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem
                                                className="gap-2"
                                                onClick={() => void handleToggleRead(item)}
                                            >
                                                <MailOpen className="w-4 h-4" />
                                                {item.unread
                                                    ? t('rowMenu.markRead')
                                                    : t('rowMenu.markUnread')}
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                className="gap-2"
                                                onClick={() =>
                                                    void handleArchive(item, !isArchived)
                                                }
                                            >
                                                {isArchived ? (
                                                    <ArchiveRestore className="w-4 h-4" />
                                                ) : (
                                                    <Archive className="w-4 h-4" />
                                                )}
                                                {isArchived
                                                    ? t('rowMenu.unarchive')
                                                    : t('rowMenu.archive')}
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                className="gap-2"
                                                onClick={() => void handleDelete(item)}
                                            >
                                                <Trash2 className="w-4 h-4" />
                                                {t('rowMenu.delete')}
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </li>
                        );
                    })}
                </ul>

                <section
                    className={cn(
                        'rounded-xl border border-border dark:border-border-dark p-5 min-h-[20rem]',
                        selectedId && 'max-lg:order-first',
                    )}
                    data-testid="inbox-detail"
                >
                    {!active && missed ? (
                        <MissedMessage linked={missed} onRetry={() => router.refresh()} />
                    ) : !active ? (
                        <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                            {t('detail.none')}
                        </p>
                    ) : (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-lg font-semibold text-text dark:text-text-dark">
                                    {active.title}
                                </h2>
                                <p className="mt-1 text-xs text-text-secondary dark:text-text-secondary-dark">
                                    {t(`kind.${active.kind}`)} ·{' '}
                                    <ShowDateTime value={active.createdAt} />
                                </p>
                                {/* Slice Q — node / Task / branch a fleet question came
                                    from. The reply box below is the same one a cloud
                                    question uses: the answer resumes the parked run on
                                    that branch. */}
                                <InboxFleetSource item={active} />
                                <InboxSessionSource item={active} />
                                {/* Integration inbox push — the badge and a safe link
                                    back to the item in the product that filed it. The
                                    reply box below answers it like any other item. */}
                                <InboxIntegrationSource item={active} />
                            </div>

                            <InboxEmailHeader item={active} />

                            {isAwaitingReply(active) && (
                                <div
                                    className="rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
                                    data-testid="inbox-waiting-banner"
                                >
                                    {t('detail.waitingBanner')}
                                </div>
                            )}

                            <p
                                dir="auto"
                                className="whitespace-pre-wrap text-sm text-text dark:text-text-dark"
                            >
                                {active.body}
                            </p>

                            <InboxWithdrawnAnswers item={active} />

                            {active.status !== 'open' && <InboxAnswerSummary item={active} />}

                            {active.status === 'answered' && (
                                <InboxAnswerUndo
                                    key={`${active.id}:${active.answeredAt}`}
                                    item={active}
                                    onSendingChange={handleSendingChange}
                                    onUndone={handleUndone}
                                />
                            )}

                            {active.status === 'open' && (
                                <InboxReplyComposer
                                    key={active.id}
                                    item={active}
                                    onSendingChange={handleSendingChange}
                                    onReplied={handleReplied}
                                />
                            )}

                            {/* My Decisions — the same item, read with what is
                                waiting behind it and ranked against every other
                                decision. Notices are not decisions. */}
                            {isInboxDecisionKind(active.kind) && (
                                <Link
                                    href={buildDecisionsHref(
                                        { tab: active.status === 'open' ? 'open' : active.status },
                                        active.id,
                                    )}
                                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                                    data-testid="inbox-open-in-decisions"
                                >
                                    <ListChecks className="w-3.5 h-3.5" />
                                    {t('detail.openInDecisions')}
                                </Link>
                            )}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}
