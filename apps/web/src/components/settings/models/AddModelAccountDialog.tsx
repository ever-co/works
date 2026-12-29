'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
    MODEL_ROUTING_LIMITS,
    type ModelAccountView,
    type ModelProviderView,
} from '@ever-works/contracts';
import { addModelAccountAction } from '@/app/actions/settings/model-accounts';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { ModelAccountPosition } from '@/lib/api/model-accounts';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { CredentialFields, filledCredentials } from './CredentialFields';
import { ModelAccountDialog } from './ModelAccountDialog';
import {
    isUnchecked,
    limitCount,
    mayBeSavedUnchecked,
    reachedLimit,
} from './model-accounts.shared';
import { useRefusalMessage } from './use-refusal-message';

const POSITIONS: readonly ModelAccountPosition[] = ['first', 'last'];

interface AddModelAccountDialogProps {
    /** The providers an account can be added for. Never empty. */
    providers: readonly ModelProviderView[];
    accounts: readonly ModelAccountView[];
    /** The provider whose section asked for the account; null lets the person choose. */
    providerPluginId: string | null;
    onAdded: (account: ModelAccountView) => void;
    onClose: () => void;
}

/** Who comes without a provider looks for one that isn't in the list yet. */
function firstChoice(
    providers: readonly ModelProviderView[],
    accounts: readonly ModelAccountView[],
): string {
    const listedIds = new Set(accounts.map((account) => account.providerPluginId));
    const unlisted = providers.find((one) => !listedIds.has(one.providerPluginId));
    const choice = unlisted ?? providers[0];
    return choice.providerPluginId;
}

export function AddModelAccountDialog({
    providers,
    accounts,
    providerPluginId,
    onAdded,
    onClose,
}: AddModelAccountDialogProps) {
    const t = useTranslations('dashboard.settings.models');
    const refusalMessage = useRefusalMessage();
    const providerFieldId = useId();
    const [selectedId, setSelectedId] = useState(
        () => providerPluginId ?? firstChoice(providers, accounts),
    );
    const [label, setLabel] = useState('');
    const [credentials, setCredentials] = useState<Record<string, string>>({});
    const [position, setPosition] = useState<ModelAccountPosition>('last');
    const [error, setError] = useState<string | null>(null);
    const [couldNotCheck, setCouldNotCheck] = useState(false);
    const [pending, startTransition] = useTransition();

    const provider = providers.find((one) => one.providerPluginId === selectedId) ?? providers[0];
    const providerName = provider.providerName;
    const limit = reachedLimit(accounts, provider.providerPluginId);
    const hasOtherAccounts = accounts.some(
        (account) => account.providerPluginId === provider.providerPluginId,
    );

    const chooseProvider = (id: string) => {
        setSelectedId(id);
        // A key typed for one provider must never be sent to another one.
        setCredentials({});
        setError(null);
        setCouldNotCheck(false);
    };

    const add = (saveUnchecked: boolean) => {
        const name = label.trim();
        const filled = filledCredentials(credentials);
        if (!name) {
            setError(t('errors.missingName'));
            return;
        }
        if (Object.keys(filled).length === 0) {
            setError(t('errors.missingKey'));
            return;
        }
        setError(null);
        setCouldNotCheck(false);
        startTransition(async () => {
            try {
                const result = await addModelAccountAction({
                    providerPluginId: provider.providerPluginId,
                    label: name,
                    credentials: filled,
                    position,
                    ...(saveUnchecked ? { saveUnchecked } : {}),
                });
                if (!result.success) {
                    setCouldNotCheck(mayBeSavedUnchecked(result.refusal));
                    setError(refusalMessage(result.refusal, { providerName, accountName: name }));
                    return;
                }
                const message = isUnchecked(result.data)
                    ? 'messages.addedUnchecked'
                    : 'messages.added';
                toast.success(t(message, { name, provider: providerName }));
                onAdded(result.data);
            } catch (failure) {
                setError(readableErrorMessage(failure, t('errors.generic')));
            }
        });
    };

    const title = providerPluginId ? t('add.titleFor', { provider: providerName }) : t('add.title');
    const idleLabel = couldNotCheck ? t('actions.tryAgain') : t('add.submit');
    const submitLabel = pending ? t('add.checking', { provider: providerName }) : idleLabel;
    const saveAnyway = { label: t('actions.saveUnchecked'), onClick: () => add(true) };

    return (
        <ModelAccountDialog
            title={title}
            submitLabel={submitLabel}
            submitDisabled={limit !== null}
            pending={pending}
            error={error}
            alternative={couldNotCheck ? saveAnyway : null}
            onSubmit={() => add(false)}
            onClose={onClose}
        >
            {providerPluginId === null && (
                <div>
                    <label
                        htmlFor={providerFieldId}
                        className="mb-2 block text-xs font-medium text-text dark:text-text-dark"
                    >
                        {t('add.provider')}
                    </label>
                    <Select
                        id={providerFieldId}
                        aria-label={t('add.provider')}
                        value={provider.providerPluginId}
                        onValueChange={chooseProvider}
                        disabled={pending}
                        data-testid="model-account-provider"
                    >
                        {providers.map((one) => (
                            <option key={one.providerPluginId} value={one.providerPluginId}>
                                {one.providerName}
                            </option>
                        ))}
                    </Select>
                </div>
            )}

            {limit !== null && (
                <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-text dark:text-text-dark">
                    {t(`limit.${limit}`, { limit: limitCount(limit), provider: providerName })}
                </p>
            )}

            <div>
                <Input
                    label={t('fields.name')}
                    dir="auto"
                    value={label}
                    maxLength={MODEL_ROUTING_LIMITS.accountLabelMaxLength}
                    disabled={pending}
                    onChange={(event) => setLabel(event.target.value)}
                    data-testid="model-account-name"
                />
                <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark">
                    {t('fields.nameHelp')}
                </p>
            </div>

            <CredentialFields
                fields={provider.credentialFields}
                values={credentials}
                onChange={setCredentials}
                disabled={pending}
            />

            {hasOtherAccounts && (
                <fieldset disabled={pending}>
                    <legend className="mb-2 text-xs font-medium text-text dark:text-text-dark">
                        {t('add.position')}
                    </legend>
                    <div className="space-y-2">
                        {POSITIONS.map((value) => (
                            <label
                                key={value}
                                className="flex items-start gap-2 text-sm text-text dark:text-text-dark"
                            >
                                <input
                                    type="radio"
                                    name="model-account-position"
                                    className="mt-1"
                                    value={value}
                                    checked={position === value}
                                    onChange={() => setPosition(value)}
                                />
                                <span>{t(`add.${value}`)}</span>
                            </label>
                        ))}
                    </div>
                </fieldset>
            )}

            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                {t('add.billing', { provider: providerName })}
            </p>
        </ModelAccountDialog>
    );
}
