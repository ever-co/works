'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { answerHomeDecisionAction } from '@/app/actions/dashboard/home';
import { INBOX_ROUTED_MESSAGE_KEY, type InboxReplyOutcome } from '@/lib/api/inbox.shared';

type AnswerOutcome = Pick<InboxReplyOutcome, 'routed' | 'restart'>;

export type DecisionAnswerState = 'idle' | 'answering' | 'failed';

/**
 * Home (AW-19) — answers one decision of `Needs you` with one of its choices
 * and says what became of the answer, in the words the Inbox uses.
 */
export function useDecisionAnswer(decisionId: string, onAnswered: (id: string) => void) {
    const t = useTranslations('dashboard.inbox');
    const [state, setState] = useState<DecisionAnswerState>('idle');

    const announce = ({ routed, restart }: AnswerOutcome) => {
        if (routed === 'already-decided') {
            toast.info(t(INBOX_ROUTED_MESSAGE_KEY[routed]));
            return;
        }
        if (restart === 'failed') {
            toast.warning(t('decisions.resolution.failed'));
            return;
        }
        if (restart === 'queued') {
            toast.success(t('decisions.resolution.queued'));
            return;
        }
        toast.success(t(INBOX_ROUTED_MESSAGE_KEY[routed] ?? INBOX_ROUTED_MESSAGE_KEY.none));
    };

    const answer = async (optionId: string) => {
        if (state === 'answering') return;
        setState('answering');
        const result = await answerHomeDecisionAction(decisionId, optionId).catch(() => null);
        if (!result?.ok) {
            setState('failed');
            return;
        }
        announce(result);
        onAnswered(decisionId);
    };

    return { state, answer };
}
