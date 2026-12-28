'use client';

import { useId, useState, useTransition, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { ModelProviderView, ModelSelection } from '@ever-works/contracts';
import { PluginModelSelect } from '@/components/plugins/form/PluginModelSelect';
import { ModelKeyNotice } from '@/components/settings/models/ModelKeyNotice';
import { Button } from '@/components/ui/button';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';

/** The Agent's own provider and model as form text. Both empty: it follows the workspace default. */
export interface AgentModelPair {
    aiProviderId: string;
    modelId: string;
}

const FOLLOWS_DEFAULT: AgentModelPair = { aiProviderId: '', modelId: '' };

function hasOwnChoice(pair: AgentModelPair): boolean {
    return pair.aiProviderId !== '' || pair.modelId !== '';
}

interface AgentModelPanelProps {
    pair: AgentModelPair;
    onChange: (pair: AgentModelPair) => void;
    providers: SearchableSelectOption[];
    /** The workspace's default model: null when none is set, undefined when it could not be read. */
    workspaceModel?: ModelSelection | null;
    /** A Work with an AI provider of its own keeps that provider ahead of the workspace default. */
    belongsToWork: boolean;
    /** Which AI providers have a key. Without them nothing is said about keys. */
    modelProviders?: readonly ModelProviderView[];
    canManageModels?: boolean;
}

const NOT_KNOWN: readonly ModelProviderView[] = [];

/**
 * Where an Agent's model comes from: the workspace default, or a choice of its
 * own. The page's "Save settings" stores the choice with the other settings.
 */
export function AgentModelPanel({
    pair,
    onChange,
    providers,
    workspaceModel,
    belongsToWork,
    modelProviders = NOT_KNOWN,
    canManageModels = false,
}: AgentModelPanelProps) {
    const t = useTranslations('dashboard.agentsPage.settings.modelPanel');
    const groupName = useId();
    const [isOwn, setIsOwn] = useState(hasOwnChoice(pair));
    const [ownPair, setOwnPair] = useState(pair);

    const usedProviderId = isOwn ? pair.aiProviderId : (workspaceModel?.providerPluginId ?? '');

    const followDefault = () => {
        setIsOwn(false);
        setOwnPair(pair);
        onChange(FOLLOWS_DEFAULT);
    };
    const chooseOwn = () => {
        setIsOwn(true);
        onChange(ownPair);
    };

    return (
        <fieldset className="min-w-0 space-y-4" data-testid="agent-model-panel">
            <legend className="mb-2 block text-xs font-medium text-text dark:text-text-dark">
                {t('title')}
            </legend>
            <div className="grid gap-3 md:grid-cols-2">
                <SourceOption
                    groupName={groupName}
                    label={t('follow')}
                    checked={!isOwn}
                    onChoose={followDefault}
                    testId="agent-model-follow"
                >
                    <WorkspaceModel model={workspaceModel} providers={providers} />
                    {belongsToWork && <span className="block">{t('inWork')}</span>}
                </SourceOption>
                <SourceOption
                    groupName={groupName}
                    label={t('own')}
                    checked={isOwn}
                    onChoose={chooseOwn}
                    testId="agent-model-own"
                >
                    {t('ownHint')}
                </SourceOption>
            </div>
            {workspaceModel === undefined && <WorkspaceModelRetry />}
            {isOwn && <OwnModelFields pair={pair} onChange={onChange} providers={providers} />}
            <ModelKeyNotice
                providerPluginId={usedProviderId}
                providers={modelProviders}
                canManage={canManageModels}
                opensInNewTab
            />
            {isOwn && !hasOwnChoice(pair) && (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('nothingChosen')}
                </p>
            )}
        </fieldset>
    );
}

interface SourceOptionProps {
    groupName: string;
    label: string;
    checked: boolean;
    onChoose: () => void;
    testId: string;
    children: ReactNode;
}

function SourceOption({
    groupName,
    label,
    checked,
    onChoose,
    testId,
    children,
}: SourceOptionProps) {
    return (
        <label
            className={cn(
                'flex min-w-0 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                'border-border/50 hover:bg-surface-secondary dark:border-border-dark/50 dark:hover:bg-surface-secondary-dark',
                'has-checked:border-primary/50 has-checked:bg-primary/5',
            )}
        >
            <input
                type="radio"
                name={groupName}
                checked={checked}
                onChange={onChoose}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary focus:ring-2 focus:ring-primary"
                data-testid={testId}
            />
            <span className="min-w-0">
                <span className="block text-xs font-medium text-text dark:text-text-dark">
                    {label}
                </span>
                <span className="mt-0.5 block wrap-anywhere text-[11px] leading-snug text-text-muted dark:text-text-muted-dark">
                    {children}
                </span>
            </span>
        </label>
    );
}

interface WorkspaceModelProps {
    model: ModelSelection | null | undefined;
    providers: SearchableSelectOption[];
}

function WorkspaceModel({ model, providers }: WorkspaceModelProps) {
    const t = useTranslations('dashboard.agentsPage.settings.modelPanel');
    if (model === undefined) return null;
    if (model === null) return t('followNone');

    const providerId = model.providerPluginId ?? '';
    const listed = providers.find((provider) => provider.value === providerId);
    const provider = listed?.label ?? providerId;
    if (!model.modelId) return provider;
    if (!provider) return model.modelId;
    return t('followModel', { model: model.modelId, provider });
}

function WorkspaceModelRetry() {
    const t = useTranslations('dashboard.agentsPage.settings.modelPanel');
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const readAgain = () => startTransition(() => router.refresh());

    return (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-danger">
            <span>{t('readError')}</span>
            <Button
                variant="ghost"
                size="sm"
                onClick={readAgain}
                loading={pending}
                data-testid="agent-model-retry"
            >
                {t('retry')}
            </Button>
        </div>
    );
}

type OwnModelFieldsProps = Pick<AgentModelPanelProps, 'pair' | 'onChange' | 'providers'>;

/** Both pickers accept a typed value, so an id this build does not know stays reachable. */
function OwnModelFields({ pair, onChange, providers }: OwnModelFieldsProps) {
    const t = useTranslations('dashboard.agentsPage.settings.form');
    const modelLabelId = useId();
    const { aiProviderId, modelId } = pair;
    const chooseProvider = (value: string) => {
        // The picker also fires for the provider already chosen: its model stays.
        if (value === aiProviderId) return;
        onChange({ aiProviderId: value, modelId: '' });
    };

    return (
        <div className="grid gap-4 md:grid-cols-2">
            <SearchableSelect
                label={t('aiProvider')}
                value={aiProviderId}
                onChange={chooseProvider}
                options={providers}
                emptyOptionLabel={t('accountDefault')}
                placeholder={t('accountDefault')}
                allowCustom
                customLabel={t('customProvider')}
                customPlaceholder={t('customProviderExample')}
                testId="agent-ai-provider"
            />
            <div role="group" aria-labelledby={modelLabelId}>
                <p
                    id={modelLabelId}
                    className="mb-2 block text-xs font-medium text-text dark:text-text-dark"
                >
                    {t('model')}
                </p>
                <PluginModelSelect
                    pluginId={aiProviderId}
                    value={modelId}
                    onChange={(value) => onChange({ aiProviderId, modelId: value })}
                    // An Agent can hold a model without a provider: that model stays editable.
                    disabled={!hasOwnChoice(pair)}
                />
                <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark">
                    {hasOwnChoice(pair) ? t('modelHint') : t('modelNeedsProvider')}
                </p>
            </div>
        </div>
    );
}
