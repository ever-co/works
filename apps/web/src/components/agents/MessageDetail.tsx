import { useTranslations } from 'next-intl';
import type { EmailMessageDetail } from '@/lib/api/email-addresses';
import { answeredMailOf, answersElsewhereOf, canReplyTo } from '@/lib/agent-mail-reply';
import { ShowDateTime } from '@/components/ui/show-datetime';
import { TextArrow } from '@/components/ui/text-arrow';
import { Link } from '@/i18n/navigation';
import { AnswersElsewhereNote } from './AnswersElsewhereNote';

interface Props {
    agentId: string;
    message: EmailMessageDetail;
}

/**
 * EW-680 / T31 — Per-message detail view. Server component (read-only).
 * Renders the HTML body in a sandboxed iframe when present, else the
 * plain-text body. Reply opens the composer as the answer to this message.
 */
export function MessageDetail({ agentId, message }: Props) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');
    const when = message.receivedAt ?? message.sentAt ?? message.createdAt;
    const answers = answersElsewhereOf(answeredMailOf(message));
    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
                <Link href={`/agents/${agentId}/inbox`} className="text-sm text-muted-foreground">
                    <TextArrow to="back" /> {t('back')}
                </Link>
                {canReplyTo(message, agentId) && (
                    <Link
                        href={`/agents/${agentId}/inbox/compose?replyTo=${message.id}`}
                        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                    >
                        {t('reply.button')}
                    </Link>
                )}
            </div>

            <header className="space-y-1 border-b pb-4">
                <h1 className="text-xl font-semibold">{message.subject}</h1>
                <div className="text-sm text-muted-foreground">
                    <span
                        className={
                            message.direction === 'inbound'
                                ? 'text-green-700 dark:text-green-300'
                                : 'text-blue-700 dark:text-blue-300'
                        }
                    >
                        {message.direction === 'inbound'
                            ? `↓ ${t('inbound')}`
                            : `↑ ${t('outbound')}`}
                    </span>{' '}
                    · <ShowDateTime value={when} /> · {t('via', { provider: message.pluginId })}
                    {message.deliveryStatus ? ` · ${message.deliveryStatus}` : ''}
                </div>
                <div className="text-sm">
                    <div>
                        <span className="text-muted-foreground">{t('from')}:</span> {message.from}
                    </div>
                    <div>
                        <span className="text-muted-foreground">{t('to')}:</span>{' '}
                        {message.toAddresses.join(', ')}
                    </div>
                    {message.ccAddresses?.length ? (
                        <div>
                            <span className="text-muted-foreground">{t('cc')}:</span>{' '}
                            {message.ccAddresses.join(', ')}
                        </div>
                    ) : null}
                </div>
                {answers && <AnswersElsewhereNote answers={answers} />}
            </header>

            {message.bodyHtml ? (
                <iframe
                    title={t('bodyTitle')}
                    sandbox=""
                    srcDoc={message.bodyHtml}
                    className="h-[60vh] w-full rounded-md border bg-white"
                />
            ) : (
                <pre dir="auto" className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                    {message.bodyText}
                </pre>
            )}
        </div>
    );
}
