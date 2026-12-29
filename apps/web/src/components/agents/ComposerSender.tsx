import { useTranslations } from 'next-intl';
import type { AgentMailSender } from '@/lib/api/email-addresses';
import { ROUTES } from '@/lib/constants';
import { Link } from '@/i18n/navigation';

interface Props {
    agentId: string;
    sender: AgentMailSender | null | undefined;
    /** The addresses the person can pick from. With one or none there is nothing to pick. */
    choices: AgentMailSender[];
    onPick: (addressId: string) => void;
}

const NOTICE =
    'break-words rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200';

/** Names the address the email leaves from, or what is missing before one can leave. */
export function ComposerSender({ agentId, sender, choices, onPick }: Props) {
    const hasChoice = Boolean(sender) && choices.length > 1;
    if (!hasChoice) return <SenderLine agentId={agentId} sender={sender} />;
    return (
        <div className="space-y-2">
            <SenderChoice senderId={sender?.id} choices={choices} onPick={onPick} />
            {!sender?.canSend && <SenderLine agentId={agentId} sender={sender} />}
        </div>
    );
}

function SenderChoice({
    senderId,
    choices,
    onPick,
}: Pick<Props, 'choices' | 'onPick'> & { senderId?: string }) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');
    return (
        <div className="space-y-1">
            <label htmlFor="from" className="text-sm font-medium">
                {t('from')}
            </label>
            <select
                id="from"
                value={senderId}
                onChange={(e) => onPick(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            >
                {choices.map(({ id, address }) => (
                    <option key={id} value={id}>
                        {address}
                    </option>
                ))}
            </select>
        </div>
    );
}

function SenderLine({ agentId, sender }: Pick<Props, 'agentId' | 'sender'>) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');

    if (sender === undefined) return null;

    if (sender === null) {
        return (
            <p className={NOTICE}>
                {t('sender.none')}{' '}
                <Link
                    href={ROUTES.DASHBOARD_AGENT_INBOX(agentId)}
                    className="font-medium underline"
                >
                    {t('sender.assign')}
                </Link>
            </p>
        );
    }

    if (!sender.canSend) {
        return (
            <p className={NOTICE}>
                {t('sender.unconfirmed', { address: sender.address })}{' '}
                <Link href={ROUTES.DASHBOARD_SETTINGS_EMAILS} className="font-medium underline">
                    {t('sender.confirm')}
                </Link>
            </p>
        );
    }

    return (
        <p className="break-words text-sm">
            <span className="text-muted-foreground">{t('from')}:</span> <bdi>{sender.address}</bdi>
        </p>
    );
}
