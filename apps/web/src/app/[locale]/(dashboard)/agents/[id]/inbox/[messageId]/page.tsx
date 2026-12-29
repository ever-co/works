import { emailAddressesAPI } from '@/lib/api/email-addresses';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { MessageDetail } from '@/components/agents/MessageDetail';

/**
 * EW-680 / T31 — Per-Agent inbox message detail page.
 */
export default async function AgentInboxMessagePage({
    params,
}: {
    params: Promise<{ id: string; messageId: string }>;
}) {
    const { id, messageId } = await params;
    const message = await emailAddressesAPI.getMessage(messageId).catch(notFoundOrThrow);
    return <MessageDetail agentId={id} message={message} />;
}
