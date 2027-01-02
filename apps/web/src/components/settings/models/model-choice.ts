import type { ModelProviderView, ModelSelection } from '@ever-works/contracts';

/** An AI provider and one of its models, as two form fields. Empty text means "not chosen". */
export interface ModelChoice {
    providerPluginId: string;
    modelId: string;
}

export const NO_CHOICE: ModelChoice = { providerPluginId: '', modelId: '' };

export function toModelChoice(selection: ModelSelection | null | undefined): ModelChoice {
    return {
        providerPluginId: selection?.providerPluginId ?? '',
        modelId: selection?.modelId ?? '',
    };
}

export function isSameChoice(one: ModelChoice, other: ModelChoice): boolean {
    return one.providerPluginId === other.providerPluginId && one.modelId === other.modelId;
}

export function isEmptyChoice(choice: ModelChoice): boolean {
    return isSameChoice(choice, NO_CHOICE);
}

export function isCompleteChoice(choice: ModelChoice): boolean {
    return choice.providerPluginId !== '' && choice.modelId !== '';
}

/** A model belongs to one provider, so another provider starts without one. */
export function withProvider(choice: ModelChoice, providerPluginId: string): ModelChoice {
    if (choice.providerPluginId === providerPluginId) return choice;
    return { providerPluginId, modelId: '' };
}

/** The provider's name, or its id when it is not installed any more. */
export function providerNameOf(
    providerPluginId: string,
    providers: readonly ModelProviderView[],
): string {
    const provider = providers.find((one) => one.providerPluginId === providerPluginId);
    return provider?.providerName ?? providerPluginId;
}
