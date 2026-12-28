'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { MODEL_ROUTING_LIMITS, type ModelAccountView } from '@ever-works/contracts';
import {
    updateModelAccountAction,
    type ModelAccountRefusal,
} from '@/app/actions/settings/model-accounts';
import { Input } from '@/components/ui/input';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { ModelAccountDialog } from './ModelAccountDialog';
import { useRefusalMessage } from './use-refusal-message';

interface RenameModelAccountDialogProps {
    account: ModelAccountView;
    onRenamed: (account: ModelAccountView) => void;
    onRefused: (refusal: ModelAccountRefusal) => void;
    onClose: () => void;
}

export function RenameModelAccountDialog({
    account,
    onRenamed,
    onRefused,
    onClose,
}: RenameModelAccountDialogProps) {
    const t = useTranslations('dashboard.settings.models');
    const refusalMessage = useRefusalMessage();
    const [label, setLabel] = useState(account.label);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const submit = () => {
        const name = label.trim();
        if (!name) {
            setError(t('errors.missingName'));
            return;
        }
        setError(null);
        startTransition(async () => {
            try {
                const result = await updateModelAccountAction(account.id, { label: name });
                if (!result.success) {
                    const context = { providerName: account.providerName, accountName: name };
                    setError(refusalMessage(result.refusal, context));
                    onRefused(result.refusal);
                    return;
                }
                toast.success(t('messages.renamed'));
                onRenamed(result.data);
            } catch (failure) {
                setError(readableErrorMessage(failure, t('errors.generic')));
            }
        });
    };

    return (
        <ModelAccountDialog
            title={t('rename.title')}
            submitLabel={t('rename.submit')}
            pending={pending}
            error={error}
            onSubmit={submit}
            onClose={onClose}
        >
            <Input
                label={t('fields.name')}
                dir="auto"
                value={label}
                maxLength={MODEL_ROUTING_LIMITS.accountLabelMaxLength}
                disabled={pending}
                onChange={(event) => setLabel(event.target.value)}
                data-testid="model-account-name"
            />
        </ModelAccountDialog>
    );
}
