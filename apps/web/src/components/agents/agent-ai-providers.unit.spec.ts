import { describe, expect, it } from 'vitest';
import type { ModelProviderView } from '@ever-works/contracts';
import { agentAiProviders } from './agent-ai-providers';

const installed = (id: string, name: string): ModelProviderView => ({
    providerPluginId: id,
    providerName: name,
    credentialFields: [],
    acceptsAccounts: true,
    isUsable: true,
    accountCount: 0,
});

const SWITCHED_ON = [{ id: 'provider-c', name: 'Provider C' }];
const INSTALLED = [
    installed('provider-a', 'Provider A'),
    installed('provider-b', 'Provider B'),
    installed('provider-c', 'Provider C'),
];

describe('agentAiProviders', () => {
    it('gives the provider of the workspace default its name when the person did not switch it on', () => {
        const providers = agentAiProviders(SWITCHED_ON, INSTALLED, [null, 'provider-a']);
        expect(providers).toEqual([
            { id: 'provider-a', name: 'Provider A' },
            { id: 'provider-c', name: 'Provider C' },
        ]);
    });

    it('lists a provider once when the person switched it on', () => {
        const providers = agentAiProviders(SWITCHED_ON, INSTALLED, ['provider-c', 'provider-c']);
        expect(providers).toEqual(SWITCHED_ON);
    });

    it('keeps the switched on providers when the names could not be read', () => {
        expect(agentAiProviders(SWITCHED_ON, [], ['provider-a'])).toEqual(SWITCHED_ON);
    });
});
