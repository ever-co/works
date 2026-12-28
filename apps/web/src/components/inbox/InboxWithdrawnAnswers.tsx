'use client';

import { useTranslations } from 'next-intl';
import { ShowDateTime } from '@/components/ui/show-datetime';
import type { InboxItem } from '@/lib/api/inbox.shared';
import { answerLine } from './InboxAnswerSummary';

/** The answers its owner took back, oldest first. They stay on the record of the item. */
export function InboxWithdrawnAnswers({
    item,
}: {
    item: Pick<InboxItem, 'options' | 'withdrawnAnswers'>;
}) {
    const t = useTranslations('dashboard.inbox');
    const withdrawn = item.withdrawnAnswers ?? [];
    if (withdrawn.length === 0) return null;

    return (
        <ul className="space-y-2" data-testid="inbox-withdrawn-answers">
            {withdrawn.map((answer) => (
                <li
                    key={answer.withdrawnAt}
                    className="rounded-lg border border-dashed border-border dark:border-border-dark px-4 py-3"
                >
                    <p className="text-xs font-medium text-text-secondary dark:text-text-secondary-dark">
                        {t('decisions.undo.withdrawn')}
                        {' · '}
                        <ShowDateTime value={answer.withdrawnAt} />
                    </p>
                    <p
                        dir="auto"
                        className="mt-1 whitespace-pre-wrap break-words text-sm text-text-secondary dark:text-text-secondary-dark"
                    >
                        {answerLine(item.options, answer) || t('detail.noReplyText')}
                    </p>
                </li>
            ))}
        </ul>
    );
}
