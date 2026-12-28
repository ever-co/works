import { emailAddressesAPI } from '@/lib/api/email-addresses';
import { answeredMailOf, canReplyTo, type AnsweredMail } from '@/lib/agent-mail-reply';
import { AnsweredMailMissing } from '@/components/agents/AnsweredMailMissing';
import { Composer } from '@/components/agents/Composer';

async function loadAnsweredMail(agentId: string, messageId: string): Promise<AnsweredMail | null> {
    const message = await emailAddressesAPI.getMessage(messageId).catch(() => null);
    if (message === null) return null;
    if (!canReplyTo(message, agentId)) return null;
    return answeredMailOf(message);
}

/**
 * EW-680 / T32 — Per-Agent inbox composer page. `?replyTo=<message id>` opens
 * it as the reply to that message.
 */
export default async function AgentInboxComposePage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ replyTo?: string | string[] }>;
}) {
    const { id } = await params;
    const { replyTo } = await searchParams;
    const answeredId = Array.isArray(replyTo) ? replyTo[0] : replyTo;
    // Without an answer about the sender the composer says nothing about it.
    const senderRequest = emailAddressesAPI.getAgentSender(id).catch(() => undefined);
    if (!answeredId) return <Composer agentId={id} sender={await senderRequest} />;

    const [sender, answered] = await Promise.all([senderRequest, loadAnsweredMail(id, answeredId)]);
    if (answered === null) return <AnsweredMailMissing agentId={id} />;
    return <Composer key={answered.id} agentId={id} sender={sender} answered={answered} />;
}
