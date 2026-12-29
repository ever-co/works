'use client';

import { useTranslations } from 'next-intl';
import type { EmailMessageListItem } from '@/lib/api/email-addresses';
import { useAgentInbox, type InboxFilter } from '@/lib/hooks/use-agent-inbox';
import { useInboxStream } from '@/lib/hooks/use-inbox-stream';
import { isDecidableDraft } from '@/lib/agent-email-policy';
import { Link } from '@/i18n/navigation';
import { AgentInboxFilter } from './AgentInboxFilter';
import { AgentInboxFooter } from './AgentInboxFooter';
import { AgentInboxRow } from './AgentInboxRow';

interface Props {
    agentId: string;
    initialMessages: EmailMessageListItem[];
    /** How many messages the Agent has in all. Left out: not known. */
    initialTotal?: number;
}

function emptyTextKey(filter: InboxFilter) {
    if (filter === 'inbound') return 'list.noneReceived';
    if (filter === 'outbound') return 'list.noneSent';
    return 'empty';
}

function matching(messages: EmailMessageListItem[], filter: InboxFilter): EmailMessageListItem[] {
    if (filter === 'inbound') return messages.filter((m) => m.direction === 'inbound');
    if (filter === 'outbound') return messages.filter((m) => m.direction === 'outbound');
    return messages;
}

/**
 * EW-650 / EW-680 — Per-Agent Inbox panel UI shell.
 *
 * v0: paginated list view rendered server-side from the initial fetch.
 * SSE live-stream + message detail drawer + composer land in follow-up
 * ticks.
 *
 * Agent email (AW-05): the list is now live (`useAgentInbox` +
 * `useInboxStream`), every row shows where the message is in its life, and
 * a draft held for approval can be approved or discarded in place.
 *
 * It shows the newest 50 and adds 50 older ones at a time, for both directions
 * or one of them. On a phone each row of the table is a card.
 *
 * Security: ALL fields on EmailMessageListItem/EmailMessageDetail that
 * originate from inbound email are UNTRUSTED external content controlled by
 * arbitrary senders:
 *   - m.from       — sender address (attacker-controlled)
 *   - m.subject    — email subject  (attacker-controlled)
 *   - m.bodyText   — plain-text body (attacker-controlled)
 *   - m.bodyHtml   — HTML body      (attacker-controlled, HIGH RISK)
 *
 * React JSX text children (used here) are HTML-encoded automatically and are
 * safe. If any future component passes these fields to:
 *   - dangerouslySetInnerHTML
 *   - a markdown / rich-text renderer
 *   - template literals inserted into HTML strings
 * it MUST first sanitize via DOMPurify (or equivalent) to prevent stored XSS.
 * m.bodyHtml in particular must NEVER be rendered raw.
 */
export function AgentInboxPanel({ agentId, initialMessages, initialTotal }: Props) {
    const t = useTranslations('dashboard.agentsPage.email');
    const tInbox = useTranslations('dashboard.agentsPage.agentInbox');
    // AW-05 — the live hooks (shared per-Agent store + SSE with a polling
    // fallback). The server-rendered list shows until the first client fetch
    // lands, and stays if that fetch fails, so the page never goes blank. A
    // later failure keeps what was loaded.
    const inbox = useAgentInbox(agentId);
    useInboxStream(agentId, inbox.mutate);
    const { filter } = inbox;
    const failedAtFirst = Boolean(inbox.error) && inbox.messages.length === 0;
    const hasNothingLive = inbox.isLoading || failedAtFirst;
    let messages: EmailMessageListItem[] = inbox.messages;
    if (hasNothingLive) messages = matching(initialMessages, filter);

    const isFiltered = filter === 'inbound' || filter === 'outbound';
    let messagesOfAll = messages;
    if (isFiltered) messagesOfAll = inbox.messagesOfAll;
    const waitingDrafts = messagesOfAll.filter((m) => isDecidableDraft(m.status)).length;
    const totalOfAll = inbox.totalOfAll ?? initialTotal ?? messages.length;
    let total = inbox.total ?? messages.length;
    if (!isFiltered) total = totalOfAll;
    const isEmpty = messages.length === 0;
    const wasCounted = inbox.totalOfAll !== null || initialTotal !== undefined;
    const isCountKnown = wasCounted || !isEmpty;
    const isUnknownYet = isEmpty && initialTotal === undefined;
    const isFirstLoad = inbox.isLoading && (isFiltered || isUnknownYet);
    // Of one direction, the page itself brought only what is among the newest messages.
    const hasFailed = failedAtFirst && (isFiltered || isEmpty);
    const showsEmptyText = isEmpty && !isFirstLoad && !hasFailed;

    return (
        <div className="space-y-6">
            <header className="flex items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold">{tInbox('title')}</h1>
                    {isCountKnown && (
                        <p className="text-sm text-muted-foreground">
                            {tInbox('summary', { count: totalOfAll })}
                        </p>
                    )}
                    {waitingDrafts > 0 ? (
                        <p
                            className="text-sm font-medium text-amber-700 dark:text-amber-300"
                            data-testid="agent-inbox-waiting-drafts"
                        >
                            {t('drafts.waiting', { count: waitingDrafts })}
                        </p>
                    ) : null}
                </div>
                <Link
                    href={`/agents/${agentId}/inbox/compose`}
                    className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                >
                    {tInbox('compose')}
                </Link>
            </header>

            {(isFiltered || totalOfAll > 0) && (
                <AgentInboxFilter value={filter} onChange={inbox.setFilter} />
            )}

            {showsEmptyText && (
                <div className="rounded-lg border border-dashed p-8 text-center">
                    <p className="text-sm text-muted-foreground">{tInbox(emptyTextKey(filter))}</p>
                </div>
            )}
            {!isEmpty && (
                <table className="w-full text-sm max-md:block">
                    <thead className="border-b text-start text-muted-foreground max-md:sr-only">
                        <tr>
                            <th className="py-2 pe-3">{tInbox('direction')}</th>
                            <th className="py-2 pe-3">{tInbox('from')}</th>
                            <th className="py-2 pe-3">{tInbox('subject')}</th>
                            <th className="py-2 pe-3">{tInbox('when')}</th>
                            <th className="py-2 pe-3">{tInbox('status')}</th>
                            <th className="py-2">
                                <span className="sr-only">{t('drafts.approve')}</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody className="max-md:block max-md:space-y-3">
                        {messages.map((m) => (
                            <AgentInboxRow
                                key={m.id}
                                agentId={agentId}
                                message={m}
                                onDecided={() => void inbox.mutate()}
                            />
                        ))}
                    </tbody>
                </table>
            )}

            <AgentInboxFooter
                shown={messages.length}
                total={total}
                isFirstLoad={isFirstLoad}
                isLoadingOlder={inbox.isLoadingOlder}
                hasFailed={hasFailed}
                olderFailed={inbox.olderFailed}
                onLoadOlder={() => void inbox.loadOlder()}
                onRetry={() => void inbox.retry()}
            />
        </div>
    );
}
