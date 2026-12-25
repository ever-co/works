/**
 * The fallback to free models, end to end through the real AiOperations and the OpenAI SDK: only
 * the HTTP layer is mocked, with the answers OpenRouter sends.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ChatCompletionChunk, PluginContext, PluginSettings } from '@ever-works/plugin';
import { OpenRouterPlugin } from '../openrouter.plugin';
import { freeFallbackModels } from '../free-fallback';
import { completion, mockOpenRouter, openRouterError, streamOf } from './mock-openrouter';

const PAID = 'openai/gpt-6.1-sol';
const PLATFORM_KEY = 'sk-or-platform';
const NO_CREDIT = openRouterError(402, 'Insufficient credits. Add more using https://openrouter.ai/credits');
const TWO_FREE = { freeFallbackModels: 'first/model:free, openrouter/free' };
const PLATFORM = { apiKey: PLATFORM_KEY, defaultModel: PAID, ...TWO_FREE };

const logger = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
const envVars = { get: (key: string) => (key === 'PLUGIN_OPENROUTER_API_KEY' ? PLATFORM_KEY : undefined) };
const context = { pluginId: 'openrouter', logger, envVars } as unknown as PluginContext;

describe('OpenRouterPlugin without credit', () => {
	let plugin: OpenRouterPlugin;

	beforeEach(async () => {
		vi.clearAllMocks();
		plugin = new OpenRouterPlugin();
		await plugin.onLoad(context);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const ask = (settings: PluginSettings, model = PAID) =>
		plugin.createChatCompletion({ model, messages: [{ role: 'user', content: 'hi' }], settings });

	it('answers with a free model and says which one', async () => {
		const { models } = mockOpenRouter(NO_CREDIT, completion('first/model:free', 'free answer'));

		const response = await ask(PLATFORM);

		expect(models).toEqual([PAID, 'first/model:free']);
		expect(response.choices[0].message.content).toBe('free answer');
		expect(response.model).toBe('first/model:free');
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][0]).toContain('no credit for "openai/gpt-6.1-sol"');
	});

	it.each([
		['gone', openRouterError(404, 'No endpoints found for first/model:free.')],
		['busy', openRouterError(429, 'Rate limit exceeded: free-models-per-min.')],
		['broken', openRouterError(502, 'Provider returned error')]
	])('goes on to the next free model when one is %s', async (_name, answer) => {
		const { models } = mockOpenRouter(NO_CREDIT, answer, completion('any/model:free'));

		await expect(ask(PLATFORM)).resolves.toMatchObject({ model: 'openrouter/free' });

		expect(models).toEqual([PAID, 'first/model:free', 'openrouter/free']);
	});

	it('says "no credit" when no free model answers either', async () => {
		const gone = openRouterError(404, 'No endpoints found.');
		const { models } = mockOpenRouter(NO_CREDIT, gone, gone);

		await expect(ask(PLATFORM)).rejects.toThrow('Insufficient credits');

		expect(models).toHaveLength(3);
		expect(logger.warn).not.toHaveBeenCalled();
	});

	it('stops at once when the account is in debt, which free models refuse too', async () => {
		const { models } = mockOpenRouter(NO_CREDIT, NO_CREDIT);

		await expect(ask(PLATFORM)).rejects.toThrow('Insufficient credits');

		expect(models).toEqual([PAID, 'first/model:free']);
	});

	it('streams the answer of the free model', async () => {
		const { models } = mockOpenRouter(NO_CREDIT, streamOf('first/model:free', ['hel', 'lo']));

		const chunks: ChatCompletionChunk[] = [];
		for await (const chunk of plugin.createStreamingChatCompletion({
			model: PAID,
			messages: [{ role: 'user', content: 'hi' }],
			settings: PLATFORM
		})) {
			chunks.push(chunk);
		}

		expect(models).toEqual([PAID, 'first/model:free']);
		expect(chunks.map((chunk) => chunk.choices[0].delta.content ?? '').join('')).toBe('hello');
		expect(chunks.every((chunk) => chunk.model === 'first/model:free')).toBe(true);
	});

	it('askJson answers with a free model', async () => {
		const { models } = mockOpenRouter(NO_CREDIT, completion('first/model:free', '{"ok":true}'));

		await expect(plugin.askJson('Answer', { settings: PLATFORM })).resolves.toMatchObject({
			model: 'first/model:free'
		});

		expect(models).toEqual([PAID, 'first/model:free']);
	});

	it.each([
		["a person's own key", { ...PLATFORM, apiKey: 'sk-or-own' }, PAID],
		['another address', { ...PLATFORM, baseUrl: 'https://proxy.example.com/v1' }, PAID],
		['the fallback turned off', { ...PLATFORM, freeModelFallback: false }, PAID],
		['a list without a free model', { ...PLATFORM, freeFallbackModels: PAID }, PAID],
		['a call that asked for a free model', PLATFORM, 'some/model:free']
	])('changes nothing with %s', async (_name, settings, model) => {
		const { models } = mockOpenRouter(NO_CREDIT);

		await expect(ask(settings, model)).rejects.toThrow('Insufficient credits');

		expect(models).toEqual([model]);
	});

	it('leaves every other refusal alone', async () => {
		const { models } = mockOpenRouter(openRouterError(401, 'No auth credentials found'));

		await expect(ask(PLATFORM)).rejects.toThrow('No auth credentials found');

		expect(models).toEqual([PAID]);
	});

	it('still reports a connection without credit as not available', async () => {
		const { models } = mockOpenRouter(NO_CREDIT);

		await expect(plugin.isAvailable(PLATFORM)).resolves.toBe(false);

		expect(models).toEqual([PAID]);
	});

	describe('for a client that builds its own model', () => {
		const chat = (signal?: AbortSignal) => ({
			method: 'POST',
			body: JSON.stringify({ model: PAID, messages: [], tools: [{ type: 'function' }] }),
			signal
		});
		const url = 'https://openrouter.ai/api/v1/chat/completions';

		it('hands out the same address and key, which work without the fallback too', () => {
			expect(plugin.createTransport({}, PLATFORM)).toMatchObject({
				baseUrl: 'https://openrouter.ai/api/v1',
				apiKey: PLATFORM_KEY,
				fetchIsOptional: true
			});
			expect(plugin.createTransport({}, { ...PLATFORM, apiKey: 'sk-or-own' })).toBeNull();
		});

		it('repeats the whole call on the free model', async () => {
			const { fetchMock } = mockOpenRouter(NO_CREDIT, completion('first/model:free'));

			const answer = await plugin.createTransport({}, PLATFORM)!.fetch(url, chat());

			expect(answer.status).toBe(200);
			const repeated = JSON.parse(fetchMock.mock.calls[1][1]?.body as string);
			expect(repeated).toEqual({ model: 'first/model:free', messages: [], tools: [{ type: 'function' }] });
		});

		it('tries nothing more once the call was cancelled', async () => {
			const cancel = new AbortController();
			const { fetchMock } = mockOpenRouter(NO_CREDIT);
			fetchMock.mockImplementationOnce(async () => {
				cancel.abort();
				return new Response('{}', { status: 402 });
			});
			fetchMock.mockImplementationOnce(async () => {
				throw cancel.signal.reason;
			});

			const call = plugin.createTransport({}, PLATFORM)!.fetch(url, chat(cancel.signal));

			await expect(call).rejects.toBe(cancel.signal.reason);
			expect(fetchMock).toHaveBeenCalledTimes(2);
		});

		it('passes other calls on as they are', async () => {
			const { fetchMock } = mockOpenRouter(NO_CREDIT);

			const body = JSON.stringify({ model: 'openai/text-embedding-3-small', input: 'hi' });
			const answer = await plugin
				.createTransport({}, PLATFORM)!
				.fetch('https://openrouter.ai/api/v1/embeddings', { method: 'POST', body });

			expect(answer.status).toBe(402);
			expect(fetchMock).toHaveBeenCalledTimes(1);
		});
	});
});

describe('freeFallbackModels', () => {
	it('uses the built-in list, which ends with the free router', () => {
		const models = freeFallbackModels({});

		expect(models.at(-1)).toBe('openrouter/free');
		expect(models.slice(0, -1).every((model) => model.endsWith(':free'))).toBe(true);
	});

	it('leaves paid models and repeats out', () => {
		expect(freeFallbackModels({ freeFallbackModels: 'a/b:free, openai/gpt-6-luna,a/b:free, ,' })).toEqual([
			'a/b:free'
		]);
	});
});
