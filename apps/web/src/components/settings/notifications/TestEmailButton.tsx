'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { NOTIFICATION_TEST_EMAIL_LIMIT } from '@ever-works/contracts';
import {
    sendTestNotificationEmail,
    type TestEmailOutcome,
} from '@/app/actions/notification-preferences';
import { cn } from '@/lib/utils/cn';

type FailureReason = Extract<TestEmailOutcome, { status: 'failed' }>['reason'];

const FAILURE_TEXT_KEYS = {
    'not-configured': 'failed.notConfigured',
    'no-address': 'failed.noAddress',
    'address-unverified': 'failed.addressUnverified',
    refused: 'failed.refused',
    'server-problem': 'failed.serverProblem',
} as const satisfies Record<FailureReason, string>;

async function sendOne(): Promise<TestEmailOutcome> {
    try {
        return await sendTestNotificationEmail();
    } catch {
        return { status: 'failed', reason: 'server-problem' };
    }
}

/** Sends one email to the address of the account, and says what became of it. */
export function TestEmailButton() {
    const t = useTranslations('notifications-v2.preferences.testEmail');
    const [outcome, setOutcome] = useState<TestEmailOutcome | null>(null);
    const [isSending, startSending] = useTransition();

    const send = () => {
        setOutcome(null);
        startSending(async () => {
            const result = await sendOne();
            setOutcome(result);
        });
    };

    const outcomeText = (result: TestEmailOutcome): string => {
        switch (result.status) {
            case 'sent':
                return t('sent', { address: result.address });
            case 'throttled':
                return t('throttled', {
                    ...NOTIFICATION_TEST_EMAIL_LIMIT,
                    wait: result.minutes,
                });
            case 'failed':
                return t(FAILURE_TEXT_KEYS[result.reason]);
        }
    };

    const isSent = outcome?.status === 'sent';

    return (
        <div className="flex min-w-0 flex-col items-start gap-1">
            <button
                type="button"
                onClick={send}
                disabled={isSending}
                className="text-start text-primary underline disabled:cursor-default disabled:opacity-60"
            >
                {isSending && t('sending')}
                {!isSending && t('button')}
            </button>
            <p
                aria-live="polite"
                className={cn(
                    'text-xs break-words sm:w-0 sm:min-w-full',
                    isSent && 'text-text-secondary dark:text-text-secondary-dark',
                    !isSent && 'text-danger',
                )}
            >
                {outcome && outcomeText(outcome)}
            </p>
        </div>
    );
}
