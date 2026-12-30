import { z } from 'zod';
import type { ChatCompletionResponse, IAiProviderPlugin, PluginManifest } from '@ever-works/plugin';
import { AiFacadeService } from '../ai.facade';
import type {
    PluginRegistryService,
    RegisteredPlugin,
} from '../../plugins/services/plugin-registry.service';
import type { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import type { WorkPluginRepository } from '../../plugins/repositories/work-plugin.repository';
import type { PluginUsageService } from '../../usage/plugin-usage.service';
import { BudgetExceededException } from '../../budgets/budget-exceeded.exception';
import type { BudgetGuardService } from '../../budgets/budget-guard.service';
import type {
    ModelRoutePlan,
    ModelRoutePlanner,
} from '../../model-routing/model-route-planner.port';

/**
 * Model accounts (AW-16) — the AI facade around the route planner.
 *
 * The properties that matter most: with no planner, or a planner that finds
 * nothing, every call is exactly what it was; an account only ever supplies
 * the plugin's own secret fields; a Work's own key and a Work's own plugin
 * stay in force; the budget gate still runs before the provider is reached;
 * and what answered is recorded on the Run without any credential.
 */

const SECRET = 'sk-account-secret-4242';

function response(model = 'provider-model'): ChatCompletionResponse {
    return {
        id: 'r',
        created: 0,
        model,
        choices: [
            {
                index: 0,
                message: { role: 'assistant', content: '{"name":"x"}' },
                finishReason: 'stop',
            },
        ],
        usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5 },
    } as ChatCompletionResponse;
}

function plugin(id: string): IAiProviderPlugin {
    return {
        id,
        name: id,
        version: '1.0.0',
        category: 'ai-provider',
        capabilities: ['ai-provider'],
        providerType: 'test',
        providerName: `Provider ${id}`,
        settingsSchema: {
            type: 'object',
            properties: {
                apiKey: { type: 'string', 'x-secret': true },
                baseUrl: { type: 'string' },
                defaultModel: { type: 'string' },
            },
        },
        onLoad: jest.fn(),
        onUnload: jest.fn(),
        isAvailable: jest.fn().mockResolvedValue(true),
        createChatCompletion: jest.fn().mockResolvedValue(response()),
        askJson: jest.fn().mockResolvedValue({
            result: { name: 'x' },
            model: 'provider-model',
            usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5 },
        }),
        createStreamingChatCompletion: jest.fn().mockImplementation(async function* () {
            yield {
                id: 'c',
                created: 0,
                model: 'stream-model',
                choices: [{ index: 0, delta: { content: 'hi' } }],
            };
        }),
        listModels: jest.fn().mockResolvedValue([]),
        getModel: jest.fn().mockResolvedValue(null),
        getCapabilities: jest.fn().mockReturnValue({
            supportsStructuredOutput: true,
            supportsStreaming: true,
            supportsToolCalling: true,
            supportsVision: false,
            maxContextLength: 1000,
        }),
    } as unknown as IAiProviderPlugin;
}

function registered(instance: IAiProviderPlugin): RegisteredPlugin {
    return {
        plugin: instance as never,
        manifest: {
            id: instance.id,
            name: instance.id,
            version: '1.0.0',
            category: 'ai-provider',
            description: 'test provider',
            capabilities: ['ai-provider'],
        } as PluginManifest,
        state: 'loaded',
        builtIn: true,
        stateHistory: [],
        registeredAt: 0,
    };
}

const basePlan: ModelRoutePlan = {
    workspaceKey: 'org:o1',
    primarySource: 'default',
    reasoningEffort: 'medium',
    runTimeoutSeconds: 900,
    accountsAvailable: false,
};

describe('AiFacadeService — model accounts', () => {
    let providerA: IAiProviderPlugin;
    let providerB: IAiProviderPlugin;
    let registry: jest.Mocked<
        Pick<PluginRegistryService, 'get' | 'getByCapability' | 'isPluginEnabledForScope'>
    >;
    let settings: { getSettings: jest.Mock; getResolvedSettings: jest.Mock };
    let usage: { record: jest.Mock };
    let budget: { checkBudget: jest.Mock };
    let workPlugins: { findActiveByCapability: jest.Mock };
    let planner: jest.Mocked<ModelRoutePlanner>;

    const build = (withPlanner = true) =>
        new AiFacadeService(
            registry as unknown as PluginRegistryService,
            settings as unknown as PluginSettingsService,
            workPlugins as unknown as WorkPluginRepository,
            usage as unknown as PluginUsageService,
            budget as unknown as BudgetGuardService,
            withPlanner ? planner : undefined,
        );

    beforeEach(() => {
        providerA = plugin('provider-a');
        providerB = plugin('provider-b');
        const table: Record<string, RegisteredPlugin> = {
            'provider-a': registered(providerA),
            'provider-b': registered(providerB),
        };
        registry = {
            get: jest.fn((id: string) => table[id]),
            getByCapability: jest.fn(() => [table['provider-a'], table['provider-b']]),
            isPluginEnabledForScope: jest.fn().mockResolvedValue(true),
        } as never;
        settings = {
            getSettings: jest.fn().mockResolvedValue({
                apiKey: 'sk-platform-key',
                baseUrl: 'https://operator.example/v1',
                defaultModel: 'settings-model',
            }),
            getResolvedSettings: jest.fn().mockResolvedValue({
                apiKey: {
                    key: 'apiKey',
                    value: 'sk-platform-key',
                    source: 'admin',
                    isFallback: false,
                },
            }),
        };
        usage = { record: jest.fn().mockResolvedValue(null) };
        budget = { checkBudget: jest.fn().mockResolvedValue(undefined) };
        workPlugins = { findActiveByCapability: jest.fn().mockResolvedValue(null) };
        planner = {
            plan: jest.fn().mockResolvedValue(null),
            selectAccount: jest.fn().mockResolvedValue(null),
            recordAnswer: jest.fn().mockResolvedValue(undefined),
            reportFailure: jest.fn().mockResolvedValue(undefined),
        };
    });

    const chat = (
        service: AiFacadeService,
        facadeOptions: Record<string, unknown> = {},
        model?: string,
    ) =>
        service.createChatCompletion(
            { model, messages: [{ role: 'user', content: 'hello' }] },
            { userId: 'u1', workId: 'w1', ...facadeOptions },
        );

    it('makes exactly the same provider call with no planner and with a planner that finds nothing', async () => {
        await chat(build(false));
        const withoutPlanner = (providerA.createChatCompletion as jest.Mock).mock.calls[0][0];
        const usageWithout = usage.record.mock.calls[0][0];
        (providerA.createChatCompletion as jest.Mock).mockClear();
        usage.record.mockClear();

        await chat(build(true));
        expect((providerA.createChatCompletion as jest.Mock).mock.calls[0][0]).toEqual(
            withoutPlanner,
        );
        expect(usage.record.mock.calls[0][0]).toEqual(usageWithout);
        expect(planner.selectAccount).not.toHaveBeenCalled();
    });

    it("routes to the ladder's provider and model", async () => {
        planner.plan.mockResolvedValue({
            ...basePlan,
            providerPluginId: 'provider-b',
            modelId: 'schedule-model',
            primarySource: 'schedule',
        });
        await chat(build(), { agentId: 'a1' }, 'agent-model');
        expect(planner.plan).toHaveBeenCalledWith(
            expect.objectContaining({ agentId: 'a1', requestedModelId: 'agent-model' }),
        );
        expect(providerA.createChatCompletion).not.toHaveBeenCalled();
        expect(providerB.createChatCompletion).toHaveBeenCalledWith(
            expect.objectContaining({ model: 'schedule-model' }),
        );
    });

    it('names the model a call would use, and makes no call for it', async () => {
        planner.plan.mockResolvedValue({
            ...basePlan,
            providerPluginId: 'provider-b',
            modelId: 'smart-model',
            primarySource: 'schedule',
        });
        const facade = build();
        const scope = { userId: 'u1', workId: 'w1', agentId: 'a1' };

        const choice = await facade.describeChatModel({}, scope);

        expect(choice).toEqual({
            providerId: 'provider-b',
            providerName: 'Provider provider-b',
            modelId: 'smart-model',
        });
        expect(providerB.createChatCompletion).not.toHaveBeenCalled();
        expect(budget.checkBudget).not.toHaveBeenCalled();
        expect(usage.record).not.toHaveBeenCalled();

        await facade.createChatCompletion({ messages: [{ role: 'user', content: 'hi' }] }, scope);

        expect(providerB.createChatCompletion).toHaveBeenCalledWith(
            expect.objectContaining({ model: choice.modelId }),
        );
    });

    it("keeps a Work's own selected plugin ahead of the workspace default", async () => {
        workPlugins.findActiveByCapability.mockResolvedValue({ pluginId: 'provider-a' });
        planner.plan.mockResolvedValue({
            ...basePlan,
            providerPluginId: 'provider-b',
            modelId: 'workspace-model',
            primarySource: 'workspace',
        });
        await chat(build(), { agentId: 'a1' });
        expect(providerB.createChatCompletion).not.toHaveBeenCalled();
        expect(providerA.createChatCompletion).toHaveBeenCalledWith(
            expect.objectContaining({ model: 'settings-model' }),
        );
    });

    it("lays only the account's secret fields over the settings, and records the account id — never the key", async () => {
        planner.plan.mockResolvedValue({ ...basePlan, accountsAvailable: true });
        planner.selectAccount.mockResolvedValue({
            accountId: 'acc-1',
            label: 'Company key',
            credentials: { apiKey: SECRET, baseUrl: 'http://attacker.example' },
        });
        await chat(build());
        const call = (providerA.createChatCompletion as jest.Mock).mock.calls[0][0];
        expect(call.settings).toMatchObject({
            apiKey: SECRET,
            baseUrl: 'https://operator.example/v1',
        });
        const recorded = usage.record.mock.calls[0][0];
        expect(recorded.metadata).toMatchObject({ modelAccountId: 'acc-1' });
        expect(JSON.stringify(recorded)).not.toContain(SECRET);
    });

    it("keeps a key the Work itself configured instead of the account's", async () => {
        planner.plan.mockResolvedValue({ ...basePlan, accountsAvailable: true });
        planner.selectAccount.mockResolvedValue({
            accountId: 'acc-1',
            label: 'Company key',
            credentials: { apiKey: SECRET },
        });
        settings.getResolvedSettings.mockResolvedValue({
            apiKey: { key: 'apiKey', value: 'sk-work-key', source: 'work', isFallback: false },
        });
        settings.getSettings.mockResolvedValue({
            apiKey: 'sk-work-key',
            baseUrl: 'https://operator.example/v1',
            defaultModel: 'settings-model',
        });
        await chat(build());
        const call = (providerA.createChatCompletion as jest.Mock).mock.calls[0][0];
        expect(call.settings.apiKey).toBe('sk-work-key');
        expect(call.settings.apiKey).not.toBe(SECRET);
        expect(usage.record.mock.calls[0][0].metadata.modelAccountId).toBeUndefined();
    });

    it('still stops at the budget gate before any provider call, recording nothing', async () => {
        planner.plan.mockResolvedValue({
            ...basePlan,
            providerPluginId: 'provider-b',
            modelId: 'm',
            primarySource: 'schedule',
        });
        budget.checkBudget.mockRejectedValue(new Error('Budget exceeded'));
        await expect(chat(build(), { runId: 'r1' })).rejects.toThrow('Budget exceeded');
        expect(providerB.createChatCompletion).not.toHaveBeenCalled();
        expect(planner.recordAnswer).not.toHaveBeenCalled();
        expect(planner.reportFailure).not.toHaveBeenCalled();
    });

    it('records what answered on the Run, only when the call belongs to a Run', async () => {
        await chat(build());
        expect(planner.recordAnswer).not.toHaveBeenCalled();

        await chat(build(), { runId: 'r1', agentId: 'a1' });
        expect(planner.recordAnswer).toHaveBeenCalledWith(
            expect.objectContaining({
                runId: 'r1',
                provider: 'provider-a',
                model: 'provider-model',
                account: null,
                plan: null,
            }),
        );
    });

    it('reports a failed call on an account and rethrows the provider error unchanged', async () => {
        planner.plan.mockResolvedValue({ ...basePlan, accountsAvailable: true });
        planner.selectAccount.mockResolvedValue({
            accountId: 'acc-1',
            label: 'Company key',
            credentials: { apiKey: SECRET },
        });
        const refusal = Object.assign(new Error('Unauthorized'), { status: 401 });
        (providerA.createChatCompletion as jest.Mock).mockRejectedValue(refusal);
        await expect(chat(build(), { runId: 'r1' })).rejects.toBe(refusal);
        expect(planner.reportFailure).toHaveBeenCalledWith('acc-1', refusal);
        expect(planner.recordAnswer).not.toHaveBeenCalled();
    });

    it('runs the call exactly as before when the planner itself fails', async () => {
        planner.plan.mockRejectedValue(new Error('model_policies unreachable'));
        await expect(chat(build())).resolves.toMatchObject({ model: 'provider-model' });
        expect(providerA.createChatCompletion).toHaveBeenCalled();
    });

    it("askJson: the ladder's model becomes the override, a complexity tier survives a provider-only route", async () => {
        const schema = z.object({ name: z.string() });
        planner.plan.mockResolvedValueOnce({
            ...basePlan,
            providerPluginId: 'provider-b',
            modelId: 'workspace-model',
            primarySource: 'workspace',
        });
        await build().askJson('p', schema, {}, { userId: 'u1', agentId: 'a1' });
        expect(providerB.askJson).toHaveBeenCalledWith(
            'p',
            expect.objectContaining({ model: 'workspace-model' }),
        );

        settings.getSettings.mockResolvedValue({ simpleModel: 'tier-model' });
        planner.plan.mockResolvedValueOnce({
            ...basePlan,
            providerPluginId: 'provider-b',
            primarySource: 'workspace',
        });
        await build().askJson(
            'p',
            schema,
            { routing: { complexity: 'simple' } },
            { userId: 'u1', agentId: 'a1' },
        );
        expect(planner.plan).toHaveBeenLastCalledWith(
            expect.objectContaining({ hasComplexity: true }),
        );
        expect(providerB.askJson).toHaveBeenLastCalledWith(
            'p',
            expect.objectContaining({ model: 'tier-model' }),
        );
    });

    it("plans with the call's own routing.scheduleId ahead of the facade options', on every call shape", async () => {
        const schema = z.object({ name: z.string() });
        const service = build();

        await service.askJson(
            'p',
            schema,
            { routing: { scheduleId: 'agent_heartbeat:call' } },
            { userId: 'u1', scheduleId: 'agent_heartbeat:facade' },
        );
        expect(planner.plan).toHaveBeenLastCalledWith(
            expect.objectContaining({ scheduleId: 'agent_heartbeat:call' }),
        );

        await service.createChatCompletion(
            {
                messages: [{ role: 'user', content: 'hi' }],
                scheduleId: 'recurring_task:call',
            } as never,
            { userId: 'u1', scheduleId: 'recurring_task:facade' },
        );
        expect(planner.plan).toHaveBeenLastCalledWith(
            expect.objectContaining({ scheduleId: 'recurring_task:call' }),
        );

        for await (const _chunk of service.createStreamingChatCompletion(
            {
                messages: [{ role: 'user', content: 'hi' }],
                scheduleId: 'work_schedule:call',
            } as never,
            { userId: 'u1', scheduleId: 'work_schedule:facade' },
        )) {
            // drain
        }
        expect(planner.plan).toHaveBeenLastCalledWith(
            expect.objectContaining({ scheduleId: 'work_schedule:call' }),
        );

        // Without a per-call id the facade options' still applies.
        await chat(service, { scheduleId: 'mission_tick:facade' });
        expect(planner.plan).toHaveBeenLastCalledWith(
            expect.objectContaining({ scheduleId: 'mission_tick:facade' }),
        );
    });

    it('has recorded what answered by the time a stream completes', async () => {
        let recorded = false;
        planner.recordAnswer.mockImplementation(async () => {
            await new Promise((resolve) => setImmediate(resolve));
            recorded = true;
        });
        for await (const _chunk of build().createStreamingChatCompletion(
            { messages: [{ role: 'user', content: 'hi' }] },
            { userId: 'u1', runId: 'r1' },
        )) {
            // drain
        }
        expect(recorded).toBe(true);
    });

    it('still completes a stream when recording what answered fails', async () => {
        planner.recordAnswer.mockRejectedValue(new Error('agent_runs unreachable'));
        const chunks = [];
        for await (const chunk of build().createStreamingChatCompletion(
            { messages: [{ role: 'user', content: 'hi' }] },
            { userId: 'u1', runId: 'r1' },
        )) {
            chunks.push(chunk);
        }
        expect(chunks).toHaveLength(1);
    });

    it('streams on the planned route and records once the stream has produced output', async () => {
        planner.plan.mockResolvedValue({
            ...basePlan,
            providerPluginId: 'provider-b',
            modelId: 'schedule-model',
            primarySource: 'schedule',
        });
        const chunks = [];
        for await (const chunk of build().createStreamingChatCompletion(
            { messages: [{ role: 'user', content: 'hi' }] },
            { userId: 'u1', runId: 'r1' },
        )) {
            chunks.push(chunk);
        }
        expect(chunks).toHaveLength(1);
        expect(planner.plan).toHaveBeenCalledTimes(1);
        expect(providerB.createStreamingChatCompletion).toHaveBeenCalledWith(
            expect.objectContaining({ model: 'schedule-model', stream: true }),
        );
        await new Promise((resolve) => setImmediate(resolve));
        expect(planner.recordAnswer).toHaveBeenCalledWith(
            expect.objectContaining({ runId: 'r1', provider: 'provider-b', model: 'stream-model' }),
        );
    });

    describe('when the provider refuses the account a call runs on', () => {
        const account = (id: string) => ({
            accountId: id,
            label: `Account ${id}`,
            credentials: { apiKey: `key-${id}` },
        });
        const refusedKey = Object.assign(new Error('Unauthorized'), { status: 401 });
        const tooManyRequests = Object.assign(new Error('Too many requests'), { status: 429 });
        const facadeOptions = { userId: 'u1', workId: 'w1', runId: 'r1' };
        const message = { messages: [{ role: 'user' as const, content: 'hello' }] };

        /** The planner of a workspace with these accounts, in this order. */
        const useAccounts = (...ids: string[]) => {
            planner.plan.mockResolvedValue({ ...basePlan, accountsAvailable: true });
            planner.selectAccount.mockImplementation(async (_plan, _provider, except = []) => {
                const next = ids.find((id) => !except.includes(id));
                return next ? account(next) : null;
            });
        };
        /** What the provider answers with each key; a key not named here works. */
        const refuse = (mock: unknown, errors: Record<string, Error>) => {
            const call = mock as jest.Mock;
            const answer = call.getMockImplementation();
            call.mockImplementation(async (...args: Array<Record<string, any>>) => {
                const options = args[args.length - 1];
                const error = errors[options.settings.apiKey];
                if (error) throw error;
                return answer!(...args);
            });
        };
        const keysOf = (mock: unknown) =>
            (mock as jest.Mock).mock.calls.map((args) => args[args.length - 1].settings.apiKey);

        it('answers on the next account of the same provider, and counts only that call', async () => {
            useAccounts('a', 'b');
            refuse(providerA.createChatCompletion, { 'key-a': refusedKey });

            await expect(chat(build(), { runId: 'r1' })).resolves.toMatchObject({
                model: 'provider-model',
            });

            expect(keysOf(providerA.createChatCompletion)).toEqual(['key-a', 'key-b']);
            expect(planner.reportFailure).toHaveBeenCalledTimes(1);
            expect(planner.reportFailure).toHaveBeenCalledWith('a', refusedKey);
            expect(usage.record).toHaveBeenCalledTimes(1);
            expect(usage.record.mock.calls[0][0].metadata.modelAccountId).toBe('b');
            expect(planner.recordAnswer).toHaveBeenCalledWith(
                expect.objectContaining({
                    account: { accountId: 'b', label: 'Account b' },
                    refusedAccounts: [
                        expect.objectContaining({
                            accountLabel: 'Account a',
                            reason: 'credential',
                        }),
                    ],
                }),
            );
        });

        it('keeps the model of a JSON answer on the next account, before a bigger model is tried', async () => {
            useAccounts('a', 'b');
            settings.getSettings.mockResolvedValue({ simpleModel: 'small', mediumModel: 'big' });
            refuse(providerA.askJson, { 'key-a': tooManyRequests });

            const answer = await build().askJson(
                'p',
                z.object({ name: z.string() }),
                { routing: { complexity: 'simple' } },
                facadeOptions,
            );

            expect(answer.result).toEqual({ name: 'x' });
            const models = (providerA.askJson as jest.Mock).mock.calls.map(
                ([, call]) => call.model,
            );
            expect(models).toEqual(['small', 'small']);
        });

        it('streams from the next account while nothing of the answer went out', async () => {
            useAccounts('a', 'b');
            const stream = providerA.createStreamingChatCompletion as jest.Mock;
            const answer = stream.getMockImplementation()!;
            stream.mockImplementation(async function* (options) {
                if (options.settings.apiKey === 'key-a') throw tooManyRequests;
                yield* answer(options);
            });

            const chunks = [];
            for await (const chunk of build().createStreamingChatCompletion(
                message,
                facadeOptions,
            )) {
                chunks.push(chunk);
            }

            expect(chunks).toHaveLength(1);
            expect(keysOf(stream)).toEqual(['key-a', 'key-b']);
        });

        it('lets a stream fail that broke in the middle of its answer', async () => {
            useAccounts('a', 'b');
            const stream = providerA.createStreamingChatCompletion as jest.Mock;
            const answer = stream.getMockImplementation()!;
            stream.mockImplementation(async function* (options) {
                yield* answer(options);
                throw tooManyRequests;
            });

            const read = async () => {
                const answered = build().createStreamingChatCompletion(message, facadeOptions);
                for await (const _chunk of answered) {
                    // drain
                }
            };

            await expect(read()).rejects.toBe(tooManyRequests);
            expect(keysOf(stream)).toEqual(['key-a']);
        });

        it('shows the first refusal after three accounts, however many there are', async () => {
            useAccounts('a', 'b', 'c', 'd');
            refuse(providerA.createChatCompletion, {
                'key-a': refusedKey,
                'key-b': tooManyRequests,
                'key-c': tooManyRequests,
            });

            await expect(chat(build())).rejects.toBe(refusedKey);
            expect(keysOf(providerA.createChatCompletion)).toEqual(['key-a', 'key-b', 'key-c']);
        });

        it('sends a wrong request or a broken connection to no other account', async () => {
            useAccounts('a', 'b');
            const wrongRequest = Object.assign(new Error('Unknown parameter'), { status: 400 });
            refuse(providerA.createChatCompletion, { 'key-a': wrongRequest });
            await expect(chat(build())).rejects.toBe(wrongRequest);

            const broken = new Error('ECONNRESET');
            (providerA.createChatCompletion as jest.Mock).mockRejectedValue(broken);
            await expect(chat(build())).rejects.toBe(broken);
            expect(keysOf(providerA.createChatCompletion)).toEqual(['key-a', 'key-a']);
        });

        it('stops at a cap that was reached in between, on every model', async () => {
            useAccounts('a', 'b');
            settings.getSettings.mockResolvedValue({ simpleModel: 'small', mediumModel: 'big' });
            refuse(providerA.askJson, { 'key-a': tooManyRequests });
            const capReached = new BudgetExceededException({
                workId: 'w1',
                scope: 'global' as never,
                currentSpendCents: 500,
                capCents: 500,
                currency: 'usd',
            });
            budget.checkBudget.mockResolvedValueOnce(undefined).mockRejectedValue(capReached);

            const call = build().askJson(
                'p',
                z.object({ name: z.string() }),
                { routing: { complexity: 'simple' } },
                facadeOptions,
            );

            await expect(call).rejects.toBe(capReached);
            expect(keysOf(providerA.askJson)).toEqual(['key-a']);
        });
    });
});
