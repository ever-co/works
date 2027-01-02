'use client';

import { useTranslations } from 'next-intl';
import type { EmailMessageListItem } from '@/lib/api/email-addresses';
import { isDecidableDraft } from '@/lib/agent-email-policy';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import { AgentEmailDraftActions } from './AgentEmailDraftActions';

interface Props {
    agentId: string;
    message: EmailMessageListItem;
    onDecided: () => void;
}

const CARD_ON_A_PHONE =
    'max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1 max-md:rounded-lg max-md:border max-md:p-3';

/** One message of the list: a row of the table, and a card on a phone. */
export function AgentInboxRow({ agentId, message: m, onDecided }: Props) {
    const t = useTranslations('dashboard.agentsPage.email');
    const tInbox = useTranslations('dashboard.agentsPage.agentInbox');
    const dateTimeText = useDateTimeText();
    const when = m.receivedAt ?? m.sentAt ?? m.createdAt;
    const isInbound = m.direction === 'inbound';
    return (
        <tr className={`border-b ${CARD_ON_A_PHONE}`}>
            <td className="py-2 pe-3 max-md:order-4 max-md:p-0">
                {isInbound && (
                    <span className="text-green-700 dark:text-green-300">
                        ↓ {tInbox('inboundShort')}
                    </span>
                )}
                {!isInbound && (
                    <span className="text-blue-700 dark:text-blue-300">
                        ↑ {tInbox('outboundShort')}
                    </span>
                )}
            </td>
            {/* Security: m.from is untrusted external content; safe here as a React text child */}
            <td className="py-2 pe-3 [overflow-wrap:anywhere] xl:min-w-48 max-md:order-1 max-md:p-0">
                {m.from}
                {!isInbound && (
                    <span className="block text-xs text-muted-foreground">
                        {tInbox('to')}: {m.toAddresses.join(', ')}
                    </span>
                )}
            </td>
            <td className="py-2 pe-3 font-medium [overflow-wrap:anywhere] xl:w-1/2 max-md:order-3 max-md:col-span-2 max-md:p-0">
                <Link href={`/agents/${agentId}/inbox/${m.id}`} className="hover:underline">
                    {/* Security: m.subject is untrusted external content; safe here as a React text child */}
                    {m.subject}
                </Link>
            </td>
            <td className="py-2 pe-3 text-xs text-muted-foreground md:min-w-24 max-md:order-2 max-md:p-0 max-md:text-end">
                {dateTimeText(when)}
            </td>
            <td className="py-2 pe-3 max-md:order-5 max-md:p-0 max-md:text-end">
                {m.deliveryStatus ?? '—'}
                {m.status ? (
                    <span
                        className="ms-2 rounded bg-muted px-1.5 py-0.5 text-xs"
                        data-testid={`agent-inbox-status-${m.id}`}
                    >
                        {t(`drafts.status.${m.status}`)}
                    </span>
                ) : null}
            </td>
            <td className="py-2 max-md:order-6 max-md:col-span-2 max-md:p-0 max-md:empty:hidden">
                {isDecidableDraft(m.status) ? (
                    <AgentEmailDraftActions
                        agentId={agentId}
                        messageId={m.id}
                        onDecided={onDecided}
                    />
                ) : null}
            </td>
        </tr>
    );
}
