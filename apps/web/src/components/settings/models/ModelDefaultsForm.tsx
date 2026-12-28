'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { ModelPolicyView, ModelProviderView } from '@ever-works/contracts';
import {
    saveWorkspaceDefaultModelAction,
    type ModelPolicyRefusal,
} from '@/app/actions/settings/model-policies';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { ModelChoiceFields } from './ModelChoiceFields';
import { ModelKeyNotice } from './ModelKeyNotice';
import {
    isCompleteChoice,
    isEmptyChoice,
    isSameChoice,
    providerNameOf,
    toModelChoice,
    type ModelChoice,
} from './model-choice';

/** Some languages need more than the width of a phone for this label, so it may take a second line. */
const WRAPPING_BUTTON = 'h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-start';

interface ModelDefaultsFormProps {
    /** Null when the workspace has no default yet. */
    policy: ModelPolicyView | null;
    providers: ModelProviderView[];
}

/** Chooses the workspace's default model, or leaves it to each provider's own settings. */
export function ModelDefaultsForm({ policy, providers }: ModelDefaultsFormProps) {
    const t = useTranslations('dashboard.settings.modelDefaults');
    const [stored, setStored] = useState(policy);
    const storedChoice = toModelChoice(stored?.primaryModel);
    const [draft, setDraft] = useState(storedChoice);
    const [refusal, setRefusal] = useState<ModelPolicyRefusal | null>(null);
    const [pending, startTransition] = useTransition();

    const [shownPolicy, setShownPolicy] = useState(policy);
    // The page was read again: the newer default shows, but an unsaved choice stays.
    if (shownPolicy !== policy) {
        setShownPolicy(policy);
        setStored(policy);
        if (isSameChoice(draft, storedChoice)) setDraft(toModelChoice(policy?.primaryModel));
    }

    const hasDefault = !isEmptyChoice(storedChoice);
    const isChanged = !isSameChoice(draft, storedChoice);
    const isComplete = isCompleteChoice(draft);
    const isProviderGone =
        hasDefault &&
        !providers.some((one) => one.providerPluginId === storedChoice.providerPluginId);
    const isUnverified = !isChanged && stored?.primaryModel?.unverified === true;

    const change = (choice: ModelChoice) => {
        setRefusal(null);
        setDraft(choice);
    };

    const discard = () => change(storedChoice);

    const send = (choice: ModelChoice | null, message: string) => {
        setRefusal(null);
        startTransition(async () => {
            const result = await saveDefault(choice);
            if (!result.success) {
                setRefusal(result.refusal);
                return;
            }
            setStored(result.policy);
            setDraft(toModelChoice(result.policy.primaryModel));
            toast.success(message);
        });
    };

    const save = () => send(draft, t('saved'));
    const clear = () => send(null, t('cleared'));

    return (
        <div className="space-y-4">
            {!hasDefault && <p className="text-sm text-text dark:text-text-dark">{t('none')}</p>}
            <ModelChoiceFields
                choice={draft}
                providers={providers}
                disabled={pending}
                onChange={change}
            />
            {/* Only a person who may change the keys gets this form. */}
            <ModelKeyNotice
                providerPluginId={draft.providerPluginId}
                providers={providers}
                canManage
            />
            {isProviderGone && !isChanged && (
                <p className="text-sm text-warning">{t('providerGone')}</p>
            )}
            {isUnverified && !isProviderGone && (
                <p className="text-sm text-warning" data-testid="model-defaults-unverified">
                    {t('unverified', {
                        model: storedChoice.modelId,
                        provider: providerNameOf(storedChoice.providerPluginId, providers),
                    })}
                </p>
            )}
            {isChanged && !isComplete && (
                <p className="text-sm text-text-muted dark:text-text-muted-dark">
                    {t('modelNeeded')}
                </p>
            )}
            {refusal !== null && (
                <p role="alert" className="text-sm text-danger">
                    {t(`errors.${refusal}`)}
                </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
                {hasDefault && (
                    <Button
                        variant="ghost"
                        onClick={clear}
                        disabled={pending}
                        className={cn('me-auto', WRAPPING_BUTTON)}
                        data-testid="model-defaults-clear"
                    >
                        {t('clear')}
                    </Button>
                )}
                {isChanged && (
                    <Button
                        variant="ghost"
                        onClick={discard}
                        disabled={pending}
                        data-testid="model-defaults-discard"
                    >
                        {t('discard')}
                    </Button>
                )}
                <Button
                    onClick={save}
                    disabled={!isChanged || !isComplete}
                    loading={pending}
                    data-testid="model-defaults-save"
                >
                    {t('save')}
                </Button>
            </div>
        </div>
    );
}

/** A lost connection counts as "not saved", so the choice stays on the screen. */
async function saveDefault(choice: ModelChoice | null) {
    try {
        return await saveWorkspaceDefaultModelAction(choice);
    } catch {
        return { success: false as const, refusal: 'generic' as const };
    }
}
