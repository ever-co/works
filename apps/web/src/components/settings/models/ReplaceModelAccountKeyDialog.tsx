'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ModelAccountView, ModelProviderView } from '@ever-works/contracts';
import {
    replaceModelAccountKeyAction,
    type ModelAccountRefusal,
} from '@/app/actions/settings/model-accounts';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { CredentialFields, filledCredentials } from './CredentialFields';
import { ModelAccountDialog } from './ModelAccountDialog';
import { isUnchecked, mayBeSavedUnchecked } from './model-accounts.shared';
import { useRefusalMessage } from './use-refusal-message';

interface ReplaceModelAccountKeyDialogProps {
    account: ModelAccountView;
    provider: ModelProviderView;
    onReplaced: (account: ModelAccountView) => void;
    onRefused: (refusal: ModelAccountRefusal) => void;
    onClose: () => void;
}

/** New credentials for an account that keeps its name, its place and its history. */
export function ReplaceModelAccountKeyDialog({
    account,
    provider,
    onReplaced,
    onRefused,
    onClose,
}: ReplaceModelAccountKeyDialogProps) {
    const t = useTranslations('dashboard.settings.models');
    const refusalMessage = useRefusalMessage();
    const [credentials, setCredentials] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [couldNotCheck, setCouldNotCheck] = useState(false);
    const [pending, startTransition] = useTransition();
    const providerName = provider.providerName;

    const replace = (saveUnchecked: boolean) => {
        const filled = filledCredentials(credentials);
        if (Object.keys(filled).length === 0) {
            setError(t('errors.missingKey'));
            return;
        }
        setError(null);
        setCouldNotCheck(false);
        startTransition(async () => {
            try {
                const result = await replaceModelAccountKeyAction(account.id, {
                    credentials: filled,
                    ...(saveUnchecked ? { saveUnchecked } : {}),
                });
                if (!result.success) {
                    setCouldNotCheck(mayBeSavedUnchecked(result.refusal));
                    const context = { providerName, accountName: account.label };
                    setError(refusalMessage(result.refusal, context));
                    onRefused(result.refusal);
                    return;
                }
                const message = isUnchecked(result.data)
                    ? 'messages.replacedUnchecked'
                    : 'messages.replaced';
                toast.success(t(message, { provider: providerName }));
                onReplaced(result.data);
            } catch (failure) {
                setError(readableErrorMessage(failure, t('errors.generic')));
            }
        });
    };

    const idleLabel = couldNotCheck ? t('actions.tryAgain') : t('replace.submit');
    const submitLabel = pending ? t('add.checking', { provider: providerName }) : idleLabel;
    const saveAnyway = { label: t('actions.saveUnchecked'), onClick: () => replace(true) };

    return (
        <ModelAccountDialog
            title={t('replace.title', { name: account.label })}
            submitLabel={submitLabel}
            pending={pending}
            error={error}
            alternative={couldNotCheck ? saveAnyway : null}
            onSubmit={() => replace(false)}
            onClose={onClose}
        >
            <p className="text-sm text-text-muted dark:text-text-muted-dark">
                {t('replace.help', { provider: providerName })}
            </p>
            <CredentialFields
                fields={provider.credentialFields}
                values={credentials}
                onChange={setCredentials}
                disabled={pending}
            />
        </ModelAccountDialog>
    );
}
