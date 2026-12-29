'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { confirmEmailAddressAction } from '@/app/actions/email-addresses';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

type Outcome = 'idle' | 'confirmed' | 'invalid' | 'error';

/**
 * EW-P4-3 — the one click that confirms a tenant email address (see the
 * `/email-address/verify/[token]` page for why it is a click, not a load).
 */
export function ConfirmEmailAddressButton({ token }: { token: string }) {
    const t = useTranslations('emailAddressVerify');
    const tSettings = useTranslations('dashboard.settings');
    const answerOf = useAnswerOf();
    const [isPending, startTransition] = useTransition();
    const [outcome, setOutcome] = useState<Outcome>('idle');
    const [error, setError] = useState<string | null>(null);

    const confirm = () => {
        setError(null);
        startTransition(async () => {
            const result = await answerOf(confirmEmailAddressAction(token));
            if (!result.success) {
                setOutcome('error');
                setError(result.error);
                return;
            }
            setOutcome(result.data.verified ? 'confirmed' : 'invalid');
        });
    };

    if (outcome === 'confirmed') {
        return (
            <p className="text-sm font-medium" role="status" data-testid="email-address-verified">
                {t('confirmed')}
            </p>
        );
    }
    if (outcome === 'invalid') {
        return (
            <p className="text-sm" role="status" data-testid="email-address-verify-invalid">
                {t('invalid', {
                    settings: tSettings('title'),
                    integrations: tSettings('groups.integrations'),
                    emails: tSettings('tabs.emails'),
                })}
            </p>
        );
    }
    return (
        <div className="space-y-2">
            <Button
                onClick={confirm}
                disabled={isPending}
                data-testid="email-address-verify-button"
            >
                {isPending ? t('confirming') : t('confirm')}
            </Button>
            {error && (
                <p role="alert" className="text-sm text-red-600">
                    {error}
                </p>
            )}
        </div>
    );
}
