'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ModelAccountView } from '@ever-works/contracts';
import {
    removeModelAccountAction,
    type ModelAccountRefusal,
} from '@/app/actions/settings/model-accounts';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { ModelAccountDialog } from './ModelAccountDialog';
import { removalConsequence } from './model-accounts.shared';
import { useRefusalMessage } from './use-refusal-message';

interface RemoveModelAccountDialogProps {
    account: ModelAccountView;
    /** Every account of the same provider, in order. */
    siblings: readonly ModelAccountView[];
    onRemoved: (account: ModelAccountView) => void;
    onRefused: (refusal: ModelAccountRefusal) => void;
    onClose: () => void;
}

/** Asks before an account is removed, and says what the agents use afterwards. */
export function RemoveModelAccountDialog({
    account,
    siblings,
    onRemoved,
    onRefused,
    onClose,
}: RemoveModelAccountDialogProps) {
    const t = useTranslations('dashboard.settings.models');
    const refusalMessage = useRefusalMessage();
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const provider = account.providerName;

    const consequenceText = (): string => {
        const consequence = removalConsequence(account, siblings);
        switch (consequence.kind) {
            case 'next':
                return t('remove.next', { provider, next: consequence.next.label });
            case 'none':
                return t('remove.none', { provider });
            default:
                return t('remove.unchanged');
        }
    };

    const submit = () => {
        setError(null);
        startTransition(async () => {
            try {
                const result = await removeModelAccountAction(account.id);
                if (!result.success) {
                    const context = { providerName: provider, accountName: account.label };
                    setError(refusalMessage(result.refusal, context));
                    onRefused(result.refusal);
                    return;
                }
                toast.success(t('messages.removed', { name: account.label }));
                onRemoved(account);
            } catch (failure) {
                setError(readableErrorMessage(failure, t('errors.generic')));
            }
        });
    };

    return (
        <ModelAccountDialog
            title={t('remove.title', { name: account.label })}
            submitLabel={t('remove.submit')}
            submitVariant="danger"
            pending={pending}
            error={error}
            onSubmit={submit}
            onClose={onClose}
        >
            <p
                className="text-sm text-text dark:text-text-dark"
                data-testid="model-account-consequence"
            >
                {consequenceText()}
            </p>
            <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('remove.key')}</p>
        </ModelAccountDialog>
    );
}
