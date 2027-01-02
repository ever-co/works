'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { sendMyPasswordLink } from '@/app/actions/password-link';
import { Button } from '@/components/ui/button';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

/**
 * A sentence with the button that mails the person a link to choose a password. Once the link is
 * on its way, the sentence says where to look and what happens next.
 */
export function PasswordLink({ text }: { text: string }) {
    const t = useTranslations('dashboard.settings.security.firstPassword');
    const answerOf = useAnswerOf();
    const [isSending, startSending] = useTransition();
    const [sentTo, setSentTo] = useState<string | null>(null);

    const send = () => {
        startSending(async () => {
            const result = await answerOf(sendMyPasswordLink(), { canRepeat: true });
            if (!result.success) {
                toast.error(result.error);
                return;
            }
            setSentTo(result.email);
        });
    };

    return (
        <div className="flex flex-wrap items-start justify-between gap-3">
            <p
                aria-live="polite"
                className="min-w-0 flex-1 basis-60 break-words text-sm text-text-muted dark:text-text-muted-dark"
            >
                {sentTo === null ? text : t('sent', { email: sentTo })}
            </p>
            <Button type="button" size="sm" variant="secondary" onClick={send} loading={isSending}>
                {sentTo === null ? t('send') : t('sendAgain')}
            </Button>
        </div>
    );
}
