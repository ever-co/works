import { Test, TestingModule } from '@nestjs/testing';
import { z } from 'zod';
import {
    EverAiFailedError,
    EverAiUnavailableError,
    type ChatCompletionChunk,
    type ChatCompletionResponse,
    type IAiProviderPlugin,
    type PluginManifest,
} from '@ever-works/plugin';
import {
    AiFacadeError,
    AiFacadeService,
    EmbeddingNotConfiguredError,
    statedCostCents,
} from '../ai.facade';
import {
    PluginRegistryService,
    type RegisteredPlugin,
} from '../../plugins/services/plugin-registry.service';
import { setPluginListingGate } from '../../plugins/services/plugin-listing-gates';
import { PluginSettingsService } from '../../plugins/services/plugin-settings.service';
import { WorkPluginRepository } from '../../plugins/repositories/work-plugin.repository';
import { PluginUsageService } from '../../usage/plugin-usage.service';

/**
 * Ever AI in the AI facade: it never blocks the software. A call Ever AI
 * refuses (`EverAiUnavailableError`) is answered by the installation's own
 * provider, chosen in an explicit order; the credits Ever Platform debited
 * are recorded as the call's cost, never estimated from a price list; and Ever
 * AI is never the default provider while its listing gate withholds it.
 */
const USER = { userId: 'user-1', workId: 'work-1' };
const MESSAGES = [{ role: 'user' as const, content: 'hi' }];

function answer(model: string, usage?: ChatCompletionResponse['usage']): ChatCompletionResponse {
    return {
        id: 'r1',
        created: 1,
        model,
        choices: [
            {
                index: 0,
                message: { role: 'assistant', content: `from ${model}` },
                finishReason: 'stop',
            },
        ],
        ...(usage ? { usage } : {}),
    };
}

async function* chunks(...items: ChatCompletionChunk[]): AsyncGenerator<ChatCompletionChunk> {
    for (const item of items) yield item;
}

function textChunk(model: string, content: string): ChatCompletionChunk {
    return {
        id: 'c1',
        created: 1,
        model,
        choices: [{ index: 0, delta: { content }, finishReason: null }],
    };
}

function provider(id: string, model: string): jest.Mocked<IAiProviderPlugin> {
    return {
        id,
        name: id,
        version: '1.0.0',
        category: 'ai-provider',
        capabilities: ['ai-provider'],
        settingsSchema: { type: 'object', properties: {} },
        providerType: id,
        providerName: id,
        onLoad: jest.fn(),
        onUnload: jest.fn(),
        isAvailable: jest.fn().mockResolvedValue(true),
        createChatCompletion: jest.fn().mockResolvedValue(answer(model)),
        createStreamingChatCompletion: jest.fn(() => chunks(textChunk(model, `from ${model}`))),
        askJson: jest.fn().mockResolvedValue({ result: { name: `from ${model}` }, model }),
        createEmbedding: jest.fn().mockResolvedValue({ embeddings: [[0.1]], model }),
        listModels: jest.fn().mockResolvedValue([]),
        getModel: jest.fn().mockResolvedValue(null),
        getCapabilities: jest.fn().mockReturnValue({
            supportsStructuredOutput: true,
            supportsStreaming: true,
            supportsToolCalling: true,
            supportsVision: false,
            maxContextLength: 32768,
        }),
    } as unknown as jest.Mocked<IAiProviderPlugin>;
}

function registered(plugin: IAiProviderPlugin): RegisteredPlugin {
    return {
        plugin,
        manifest: {
            id: plugin.id,
            name: plugin.name,
            version: plugin.version,
            category: plugin.category,
            capabilities: plugin.capabilities,
        } as PluginManifest,
        state: 'loaded',
        builtIn: true,
        stateHistory: [],
        registeredAt: Date.now(),
    } as unknown as RegisteredPlugin;
}

const refused = (reason: 'credits_exhausted' | 'not_consented' | 'refused', remembered = true) =>
    new EverAiUnavailableError(reason, remembered);

describe('AiFacadeService — Ever AI', () => {
    let service: AiFacadeService;
    let everAi: jest.Mocked<IAiProviderPlugin>;
    let own: jest.Mocked<IAiProviderPlugin>;
    let record: jest.Mock;
    let plugins: RegisteredPlugin[];
    let settings: Record<string, unknown>;
    /** The Work's active AI provider (a plugin id), as the Work's plugin settings say. */
    let activeForWork: string | null;

    beforeEach(async () => {
        everAi = provider('ever-ai', 'openai/gpt-6-luna');
        own = provider('openai', 'gpt-own');
        // Ever AI first: the provider picked by default while it is listed.
        plugins = [registered(everAi), registered(own)];
        record = jest.fn().mockResolvedValue(null);
        settings = {};
        activeForWork = null;
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                AiFacadeService,
                {
                    provide: PluginRegistryService,
                    useValue: {
                        get: jest.fn((id: string) => plugins.find((p) => p.plugin.id === id)),
                        getByCapability: jest.fn(() => plugins),
                        isPluginEnabledForScope: jest.fn().mockResolvedValue(true),
                    },
                },
                {
                    provide: PluginSettingsService,
                    useValue: { getSettings: jest.fn(async () => settings) },
                },
                { provide: PluginUsageService, useValue: { record } },
                {
                    provide: WorkPluginRepository,
                    useValue: {
                        findActiveByCapability: jest.fn(async () =>
                            activeForWork ? { pluginId: activeForWork } : null,
                        ),
                    },
                },
            ],
        }).compile();
        service = module.get(AiFacadeService);
        // As the API's Ever AI service does while the installation is connected.
        setPluginListingGate('ever-ai', () => true);
    });

    afterEach(() => {
        setPluginListingGate('ever-ai', null);
        delete process.env.EVER_AI_FALLBACK_PROVIDER;
    });

    describe('createChatCompletion', () => {
        it('a refusal is answered by the own provider, with its own model', async () => {
            everAi.createChatCompletion.mockRejectedValue(refused('credits_exhausted'));
            const response = await service.createChatCompletion(
                { messages: MESSAGES, model: 'openai/gpt-6-luna' },
                USER,
            );
            expect(response.model).toBe('gpt-own');
            expect(everAi.createChatCompletion).toHaveBeenCalledTimes(1);
            expect(own.createChatCompletion).toHaveBeenCalledTimes(1);
            expect(own.createChatCompletion.mock.calls[0]?.[0].model).not.toBe('openai/gpt-6-luna');
        });

        it('a refusal of this request only is answered the same way', async () => {
            everAi.createChatCompletion.mockRejectedValue(refused('refused', false));
            expect((await service.createChatCompletion({ messages: MESSAGES }, USER)).model).toBe(
                'gpt-own',
            );
        });

        it('pinned to Ever AI: the own provider still answers a refusal', async () => {
            everAi.createChatCompletion.mockRejectedValue(refused('not_consented'));
            const response = await service.createChatCompletion(
                { messages: MESSAGES },
                { ...USER, providerOverride: 'ever-ai' },
            );
            expect(response.model).toBe('gpt-own');
        });

        it('no other provider enabled: the error says why Ever AI was not used', async () => {
            plugins = [registered(everAi)];
            everAi.createChatCompletion.mockRejectedValue(refused('credits_exhausted'));
            const error = await service
                .createChatCompletion({ messages: MESSAGES }, USER)
                .catch((e: unknown) => e);
            expect(error).toBeInstanceOf(AiFacadeError);
            expect((error as Error).message).toContain('credits are used up');
            expect((error as Error).message).toContain('No other AI provider is enabled');
        });

        it("another provider's error is never taken for an Ever AI refusal", async () => {
            plugins = [registered(own), registered(everAi)];
            own.createChatCompletion.mockRejectedValue(refused('credits_exhausted'));
            await expect(
                service.createChatCompletion({ messages: MESSAGES }, USER),
            ).rejects.toThrow();
            expect(everAi.createChatCompletion).not.toHaveBeenCalled();
        });

        it("records the credits Ever Platform debited as the cost (cents), Ever AI's own row", async () => {
            everAi.createChatCompletion.mockResolvedValue(
                answer('openai/gpt-6-luna', {
                    promptTokens: 10,
                    completionTokens: 5,
                    totalTokens: 15,
                    costCents: 7,
                }),
            );
            await service.createChatCompletion({ messages: MESSAGES }, USER);
            expect(record).toHaveBeenCalledTimes(1);
            expect(record.mock.calls[0]?.[0]).toMatchObject({
                pluginId: 'ever-ai',
                costCents: 7,
                units: 15,
            });
        });
    });

    describe('the provider that answers instead: an explicit order, never the registry order', () => {
        // Pinned to Ever AI, so the order below is the fallback's, not the first pick's.
        const PINNED = { ...USER, providerOverride: 'ever-ai' };
        let other: jest.Mocked<IAiProviderPlugin>;

        beforeEach(() => {
            other = provider('anthropic', 'claude-own');
            // Registry order: openai before anthropic.
            plugins = [registered(everAi), registered(own), registered(other)];
            everAi.createChatCompletion.mockRejectedValue(refused('credits_exhausted'));
        });

        it('nothing set: the first by plugin id', async () => {
            const response = await service.createChatCompletion({ messages: MESSAGES }, PINNED);
            expect(response.model).toBe('claude-own');
            expect(own.createChatCompletion).not.toHaveBeenCalled();
        });

        it('EVER_AI_FALLBACK_PROVIDER names it', async () => {
            process.env.EVER_AI_FALLBACK_PROVIDER = 'openai';
            activeForWork = 'anthropic';
            const response = await service.createChatCompletion({ messages: MESSAGES }, PINNED);
            expect(response.model).toBe('gpt-own');
        });

        it('EVER_AI_FALLBACK_PROVIDER names one not enabled, or Ever AI: the order goes on', async () => {
            process.env.EVER_AI_FALLBACK_PROVIDER = 'mistral';
            expect((await service.createChatCompletion({ messages: MESSAGES }, PINNED)).model).toBe(
                'claude-own',
            );
            process.env.EVER_AI_FALLBACK_PROVIDER = 'ever-ai';
            expect((await service.createChatCompletion({ messages: MESSAGES }, PINNED)).model).toBe(
                'claude-own',
            );
        });

        it("the Work's active AI provider", async () => {
            activeForWork = 'openai';
            const response = await service.createChatCompletion({ messages: MESSAGES }, PINNED);
            expect(response.model).toBe('gpt-own');
        });

        it('the one marked default for AI', async () => {
            const marked = registered(own);
            plugins = [
                registered(everAi),
                {
                    ...marked,
                    manifest: { ...marked.manifest, defaultForCapabilities: ['ai-provider'] },
                },
                registered(other),
            ];
            const response = await service.createChatCompletion({ messages: MESSAGES }, PINNED);
            expect(response.model).toBe('gpt-own');
        });
    });

    describe('a call Ever Platform debits and could not finish: a usage row of its own', () => {
        it('chat: the credits debited are its cost, outcome failed, never the own keys', async () => {
            everAi.createChatCompletion.mockRejectedValue(
                new EverAiFailedError('model_timeout', 40),
            );
            await expect(
                service.createChatCompletion({ messages: MESSAGES }, USER),
            ).rejects.toMatchObject({ code: 'ever_ai_failed' });
            expect(own.createChatCompletion).not.toHaveBeenCalled();
            expect(record).toHaveBeenCalledTimes(1);
            expect(record.mock.calls[0]?.[0]).toMatchObject({
                pluginId: 'ever-ai',
                units: 0,
                costCents: 40,
                outcome: 'failed',
                metadata: { operation: 'createChatCompletion', everAiFailed: 'model_timeout' },
            });
        });

        it('askJson: credits not said, so no cost and the cost noted as unknown', async () => {
            everAi.askJson = jest
                .fn()
                .mockRejectedValue(new EverAiFailedError('answer_incomplete', undefined));
            await expect(
                service.askJson('Name the site', z.object({ name: z.string() }), undefined, USER),
            ).rejects.toMatchObject({ code: 'ever_ai_failed' });
            expect(record).toHaveBeenCalledTimes(1);
            expect(record.mock.calls[0]?.[0]).toMatchObject({
                pluginId: 'ever-ai',
                costCents: 0,
                outcome: 'failed',
                metadata: {
                    operation: 'askJson',
                    everAiFailed: 'answer_incomplete',
                    costUnknown: true,
                },
            });
        });

        it('not taken (credits held by calls in flight, ever-co/platform#494): no row, no own keys, no escalation', async () => {
            settings = {
                simpleModel: 'a/simple',
                mediumModel: 'a/medium',
                complexModel: 'a/complex',
            };
            everAi.askJson = jest
                .fn()
                .mockRejectedValue(new EverAiFailedError('credits_held', undefined, false));
            await expect(
                service.askJson(
                    'Name the site',
                    z.object({ name: z.string() }),
                    { routing: { complexity: 'medium' } },
                    USER,
                ),
            ).rejects.toMatchObject({ code: 'ever_ai_failed', debited: false });
            expect(everAi.askJson).toHaveBeenCalledTimes(1);
            expect(own.askJson).not.toHaveBeenCalled();
            expect(record).not.toHaveBeenCalled();
        });

        it("another provider's failure writes no such row", async () => {
            plugins = [registered(own)];
            own.createChatCompletion.mockRejectedValue(new EverAiFailedError('model_timeout', 40));
            await expect(
                service.createChatCompletion({ messages: MESSAGES }, USER),
            ).rejects.toThrow();
            expect(record).not.toHaveBeenCalled();
        });

        async function drain(iterable: AsyncIterable<ChatCompletionChunk>): Promise<number> {
            let count = 0;
            for await (const chunk of iterable) count += chunk.choices.length;
            return count;
        }

        it('streaming, failed after part of the answer: the credits on the stream row', async () => {
            everAi.createStreamingChatCompletion.mockImplementation(async function* () {
                yield textChunk('openai/gpt-6-luna', 'Hel');
                throw new EverAiFailedError('model_upstream', 12);
            } as never);
            await expect(
                drain(service.createStreamingChatCompletion({ messages: MESSAGES }, USER)),
            ).rejects.toMatchObject({ code: 'ever_ai_failed' });
            expect(record).toHaveBeenCalledTimes(1);
            expect(record.mock.calls[0]?.[0]).toMatchObject({
                pluginId: 'ever-ai',
                units: 1,
                costCents: 12,
                outcome: 'failed',
                metadata: expect.objectContaining({ everAiFailed: 'model_upstream' }),
            });
        });

        it('streaming, failed before any chunk: a row of its own, never the own keys', async () => {
            everAi.createStreamingChatCompletion.mockImplementation(async function* () {
                throw new EverAiFailedError('model_timeout', 5);
            } as never);
            await expect(
                drain(service.createStreamingChatCompletion({ messages: MESSAGES }, USER)),
            ).rejects.toMatchObject({ code: 'ever_ai_failed' });
            expect(own.createStreamingChatCompletion).not.toHaveBeenCalled();
            expect(record).toHaveBeenCalledTimes(1);
            expect(record.mock.calls[0]?.[0]).toMatchObject({
                pluginId: 'ever-ai',
                units: 0,
                costCents: 5,
                outcome: 'failed',
                metadata: {
                    operation: 'createStreamingChatCompletion',
                    everAiFailed: 'model_timeout',
                },
            });
        });
    });

    describe('a whole answer whose usage never came (the stream cut after it)', () => {
        it('recorded with no estimate, the cost noted as unknown', async () => {
            everAi.createChatCompletion.mockResolvedValue(
                answer('openai/gpt-6-luna', {
                    promptTokens: 0,
                    completionTokens: 0,
                    totalTokens: 0,
                    costUnknown: true,
                }),
            );
            const response = await service.createChatCompletion({ messages: MESSAGES }, USER);
            expect(response.choices[0]?.message.content).toBe('from openai/gpt-6-luna');
            expect(record).toHaveBeenCalledTimes(1);
            expect(record.mock.calls[0]?.[0]).toMatchObject({
                pluginId: 'ever-ai',
                costCents: 0,
                metadata: expect.objectContaining({ costUnknown: true }),
            });
        });
    });

    describe('Ever AI withheld (not connected, or switched off)', () => {
        it('never the provider picked by default', async () => {
            setPluginListingGate('ever-ai', null);
            const response = await service.createChatCompletion({ messages: MESSAGES }, USER);
            expect(response.model).toBe('gpt-own');
            expect(everAi.createChatCompletion).not.toHaveBeenCalled();
        });

        it('a gate that fails withholds it too', async () => {
            setPluginListingGate('ever-ai', () => {
                throw new Error('database is down');
            });
            await service.createChatCompletion({ messages: MESSAGES }, USER);
            expect(everAi.createChatCompletion).not.toHaveBeenCalled();
        });
    });

    describe('askJson', () => {
        it('a refusal is answered by the own provider', async () => {
            everAi.askJson = jest.fn().mockRejectedValue(refused('not_consented'));
            const response = await service.askJson(
                'Name the site',
                z.object({ name: z.string() }),
                undefined,
                USER,
            );
            expect(response.result).toEqual({ name: 'from gpt-own' });
            expect(own.askJson).toHaveBeenCalledTimes(1);
        });

        it('a refusal is not escalated to a bigger model there', async () => {
            // With models to escalate to, any other failure would be tried again on one.
            settings = {
                simpleModel: 'a/simple',
                mediumModel: 'a/medium',
                complexModel: 'a/complex',
            };
            everAi.askJson = jest.fn().mockRejectedValue(refused('credits_exhausted'));
            const response = await service.askJson(
                'Name the site',
                z.object({ name: z.string() }),
                { routing: { complexity: 'simple' } },
                USER,
            );
            expect(everAi.askJson).toHaveBeenCalledTimes(1);
            expect(response.provider).toBe('openai');
        });

        it.each([
            ['debited 40 credits', new EverAiFailedError('model_timeout', 40)],
            ['cut before its end', new EverAiFailedError('answer_incomplete', undefined)],
        ])(
            'a call Ever Platform debits (%s): never escalated, never sent to the own keys',
            async (_name, failed) => {
                settings = {
                    simpleModel: 'a/simple',
                    mediumModel: 'a/medium',
                    complexModel: 'a/complex',
                };
                everAi.askJson = jest.fn().mockRejectedValue(failed);
                await expect(
                    service.askJson(
                        'Name the site',
                        z.object({ name: z.string() }),
                        { routing: { complexity: 'medium' } },
                        USER,
                    ),
                ).rejects.toMatchObject({ code: 'ever_ai_failed' });
                // One request, at most one debit.
                expect(everAi.askJson).toHaveBeenCalledTimes(1);
                expect(own.askJson).not.toHaveBeenCalled();
            },
        );
    });

    describe('createStreamingChatCompletion', () => {
        async function collect(iterable: AsyncIterable<ChatCompletionChunk>) {
            const out: ChatCompletionChunk[] = [];
            for await (const chunk of iterable) out.push(chunk);
            return out;
        }

        it('refused before the first chunk: the own provider streams instead', async () => {
            everAi.createStreamingChatCompletion.mockImplementation(async function* () {
                throw refused('credits_exhausted');
            } as never);
            const out = await collect(
                service.createStreamingChatCompletion({ messages: MESSAGES }, USER),
            );
            expect(out.map((chunk) => chunk.choices[0]?.delta.content)).toEqual(['from gpt-own']);
        });

        it('refused after a chunk reached the caller: the error, never a second answer', async () => {
            everAi.createStreamingChatCompletion.mockImplementation(async function* () {
                yield textChunk('openai/gpt-6-luna', 'Hel');
                throw refused('credits_exhausted');
            } as never);
            await expect(
                collect(service.createStreamingChatCompletion({ messages: MESSAGES }, USER)),
            ).rejects.toMatchObject({ code: 'ever_ai_unavailable' });
            expect(own.createStreamingChatCompletion).not.toHaveBeenCalled();
        });

        it('the usage chunk is recorded with its cost, and not passed on', async () => {
            everAi.createStreamingChatCompletion.mockImplementation(() =>
                chunks(textChunk('openai/gpt-6-luna', 'Hello'), {
                    id: 'c1',
                    created: 1,
                    model: 'openai/gpt-6-luna',
                    choices: [],
                    usage: { promptTokens: 9, completionTokens: 2, totalTokens: 11, costCents: 3 },
                }),
            );
            const out = await collect(
                service.createStreamingChatCompletion({ messages: MESSAGES }, USER),
            );
            expect(out).toHaveLength(1);
            expect(record).toHaveBeenCalledTimes(1);
            expect(record.mock.calls[0]?.[0]).toMatchObject({
                pluginId: 'ever-ai',
                costCents: 3,
                metadata: expect.objectContaining({ promptTokens: 9, completionTokens: 2 }),
            });
        });
    });

    describe('embeddings and the clients that build their own model', () => {
        it('embed: Ever AI creates none, the own provider does', async () => {
            const response = await service.embed(
                { input: ['a'] },
                { ...USER, providerOverride: 'ever-ai' },
            );
            expect(response).toMatchObject({ model: 'gpt-own' });
            expect(own.createEmbedding).toHaveBeenCalledTimes(1);
        });

        it('embed: with Ever AI alone, embeddings are not configured', async () => {
            plugins = [registered(everAi)];

            await expect(
                service.embed({ input: ['a'] }, { ...USER, providerOverride: 'ever-ai' }),
            ).rejects.toThrow(EmbeddingNotConfiguredError);
        });

        it('getProviderConfig: the own provider while Ever AI is not available', async () => {
            everAi.isAvailable.mockResolvedValue(false);
            const config = await service.getProviderConfig({
                ...USER,
                providerOverride: 'ever-ai',
            });
            expect(config.providerId).toBe('openai');
        });
    });
});

describe('statedCostCents', () => {
    it('the cost a provider stated, never a made-up one', () => {
        expect(
            statedCostCents({ promptTokens: 1, completionTokens: 1, totalTokens: 2, costCents: 4 }),
        ).toBe(4);
        expect(
            statedCostCents({ promptTokens: 1, completionTokens: 1, totalTokens: 2 }),
        ).toBeUndefined();
        expect(
            statedCostCents({
                promptTokens: 1,
                completionTokens: 1,
                totalTokens: 2,
                costCents: -1,
            }),
        ).toBeUndefined();
        expect(statedCostCents(undefined)).toBeUndefined();
    });
});
