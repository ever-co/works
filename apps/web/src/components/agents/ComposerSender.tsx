import { useTranslations } from 'next-intl';
import type { AgentMailSender } from '@/lib/api/email-addresses';
import { ROUTES } from '@/lib/constants';

interface Props {
    agentId: string;
    sender: AgentMailSender | null | undefined;
}

const NOTICE = 'rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900';

/** Names the address the email leaves from, or what is missing before one can leave. */
export function ComposerSender({ agentId, sender }: Props) {
    const t = useTranslations('dashboard.agentsPage.agentInbox');

    if (sender === undefined) return null;

    if (sender === null) {
        return (
            <p className={NOTICE}>
                {t('sender.none')}{' '}
                <a href={ROUTES.DASHBOARD_AGENT_INBOX(agentId)} className="font-medium underline">
                    {t('sender.assign')}
                </a>
            </p>
        );
    }

    if (!sender.canSend) {
        return (
            <p className={NOTICE}>
                {t('sender.unconfirmed', { address: sender.address })}{' '}
                <a href={ROUTES.DASHBOARD_SETTINGS_EMAILS} className="font-medium underline">
                    {t('sender.confirm')}
                </a>
            </p>
        );
    }

    return (
        <p className="break-words text-sm">
            <span className="text-muted-foreground">{t('from')}:</span> <bdi>{sender.address}</bdi>
        </p>
    );
}
