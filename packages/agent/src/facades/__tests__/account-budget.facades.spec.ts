import type { AccountBudgetGuardService } from '../../budgets/account-budget-guard.service';
import type { PluginRegistryService } from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import { BudgetExceededException } from '../../budgets/budget-exceeded.exception';
import { AiFacadeService } from '../ai.facade';
import { SearchFacadeService } from '../search.facade';

const USER_ID = 'user-marie';

const refusal = new BudgetExceededException({
    workId: null,
    scope: 'account',
    currentSpendCents: 5_012,
    capCents: 5_000,
    currency: 'usd',
});

/** A registry holding one loaded, enabled plugin, which every call resolves to. */
function registryWith(plugin: { id: string; capabilities: string[] }) {
    const registered = {
        plugin,
        manifest: {
            id: plugin.id,
            name: plugin.id,
            systemPlugin: true,
            capabilities: plugin.capabilities,
            defaultForCapabilities: plugin.capabilities,
        },
        state: 'loaded',
        builtIn: true,
        registeredAt: Date.now(),
    };
    return {
        get: jest.fn().mockReturnValue(registered),
        getAll: jest.fn().mockReturnValue([registered]),
        getByCapability: jest.fn().mockReturnValue([registered]),
        getEnabledPlugins: jest.fn().mockResolvedValue([registered]),
        isPluginEnabledForScope: jest.fn().mockResolvedValue(true),
    } as unknown as PluginRegistryService;
}

const settings = {
    getSettings: jest.fn().mockResolvedValue({ defaultModel: 'demo-model' }),
} as unknown as PluginSettingsService;

function stoppedAccount() {
    return {
        assertCanSpend: jest.fn().mockRejectedValue(refusal),
        assertCanPayFor: jest.fn().mockRejectedValue(refusal),
    };
}

describe('facades of an account stopped at its own monthly cap', () => {
    it('refuses a chat call that belongs to no Work, before the provider is reached', async () => {
        const createChatCompletion = jest.fn();
        const guard = stoppedAccount();
        const facade = new AiFacadeService(
            registryWith({
                id: 'openrouter',
                capabilities: ['ai-provider'],
                createChatCompletion,
            } as never),
            settings,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            guard as unknown as AccountBudgetGuardService,
        );

        await expect(
            facade.createChatCompletion(
                { messages: [{ role: 'user', content: 'hello' }] },
                { userId: USER_ID },
            ),
        ).rejects.toBe(refusal);
        expect(guard.assertCanSpend).toHaveBeenCalledWith(USER_ID);
        expect(createChatCompletion).not.toHaveBeenCalled();
    });

    it('refuses a search that belongs to no Work, before the provider is reached', async () => {
        const search = jest.fn();
        const plugin = { id: 'tavily', capabilities: ['search'], search };
        const guard = stoppedAccount();
        const facade = new SearchFacadeService(
            registryWith(plugin),
            settings,
            undefined,
            undefined,
            undefined,
            guard as unknown as AccountBudgetGuardService,
        );

        await expect(facade.search('garden tools', undefined, { userId: USER_ID })).rejects.toBe(
            refusal,
        );
        expect(guard.assertCanPayFor).toHaveBeenCalledWith(USER_ID, plugin);
        expect(search).not.toHaveBeenCalled();
    });
});
