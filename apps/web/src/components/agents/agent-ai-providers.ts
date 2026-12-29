import type { ModelProviderView } from '@ever-works/contracts';

export interface AgentAiProvider {
    id: string;
    name: string;
}

/**
 * The AI providers a person can pick for an Agent: the ones they switched on.
 * The Agent or the workspace default may use another one, which is added under
 * its own name, so it is never shown as a technical id.
 */
export function agentAiProviders(
    switchedOn: AgentAiProvider[],
    installed: ModelProviderView[],
    inUse: Array<string | null | undefined>,
): AgentAiProvider[] {
    const listed = new Set(switchedOn.map((provider) => provider.id));
    const added = installed
        .filter((provider) => !listed.has(provider.providerPluginId))
        .filter((provider) => inUse.includes(provider.providerPluginId))
        .map((provider) => ({ id: provider.providerPluginId, name: provider.providerName }));
    return [...switchedOn, ...added].sort((a, b) => a.name.localeCompare(b.name));
}
