import { useTranslations } from 'next-intl';
import type { AnswersElsewhere } from '@/lib/agent-mail-reply';

/**
 * Says that answers to an email go to somebody else than its sender. The sender wrote that address,
 * so one at another domain is shown next to the sender for the person to compare.
 */
export function AnswersElsewhereNote({ answers }: { answers: AnswersElsewhere }) {
    const t = useTranslations('dashboard.agentsPage.agentInbox.reply');
    const address = answers.addresses.join(', ');

    if (!answers.isOtherDomain) {
        return (
            <p className="break-words text-sm text-muted-foreground">
                {t('answersGoTo', { address })}
            </p>
        );
    }
    return (
        <p
            role="note"
            className="break-words rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
        >
            {t('answersGoTo', { address })} {t('answersCheck', { sender: answers.sender })}
        </p>
    );
}
