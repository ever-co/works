'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import type { ModelProviderView } from '@ever-works/contracts';
import { PluginModelSelect } from '@/components/plugins/form/PluginModelSelect';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { withProvider, type ModelChoice } from './model-choice';

interface ModelChoiceFieldsProps {
    choice: ModelChoice;
    providers: readonly ModelProviderView[];
    disabled: boolean;
    onChange: (choice: ModelChoice) => void;
}

/** The two pickers of a model: its AI provider, then one of that provider's models. */
export function ModelChoiceFields({
    choice,
    providers,
    disabled,
    onChange,
}: ModelChoiceFieldsProps) {
    const t = useTranslations('dashboard.settings.modelDefaults');
    const modelLabelId = useId();
    const hasProvider = choice.providerPluginId !== '';
    const options = providers.map((provider) => ({
        value: provider.providerPluginId,
        label: provider.providerName,
    }));

    return (
        <div className="grid gap-4 md:grid-cols-2">
            <SearchableSelect
                label={t('provider')}
                value={choice.providerPluginId}
                onChange={(providerPluginId) => onChange(withProvider(choice, providerPluginId))}
                options={options}
                placeholder={t('providerPlaceholder')}
                disabled={disabled}
                testId="model-choice-provider"
            />
            <div role="group" aria-labelledby={modelLabelId} data-testid="model-choice-model">
                <p
                    id={modelLabelId}
                    className="mb-2 block text-xs font-medium text-text dark:text-text-dark"
                >
                    {t('model')}
                </p>
                <PluginModelSelect
                    pluginId={choice.providerPluginId}
                    value={choice.modelId}
                    onChange={(modelId) => onChange({ ...choice, modelId })}
                    disabled={disabled || !hasProvider}
                />
                {!hasProvider && (
                    <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark">
                        {t('modelNeedsProvider')}
                    </p>
                )}
            </div>
        </div>
    );
}
