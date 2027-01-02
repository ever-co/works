import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiOperations } from '../ai-operations';

/**
 * Every AI provider plugin is an OpenAI-compatible Chat Completions endpoint, and
 * `AiOperations` reads the answer as a plain string. @langchain/openai 1.x's
 * `ChatOpenAI` sends some model names (`*codex*`, `gpt-5.6`, `gpt-5.x-pro`) to the
 * Responses API instead, where the answer comes back as content blocks and
 * `createChatCompletion` returned `''`. These pin the request to
 * `/chat/completions` for those names, and pin the tool binding that replaced the
 * `Runnable.bind()` LangChain 1.x removed.
 */

type Sent = { url: string; body: Record<string, any> };

function stubChatCompletions(
	message: Record<string, unknown>,
	reply: { finishReason?: string; usage?: Record<string, number> } = {}
): Sent[] {
	const sent: Sent[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: unknown, init: { body: string }) => {
			sent.push({ url: String(url), body: JSON.parse(init.body) });
			return new Response(
				JSON.stringify({
					id: 'r1',
					object: 'chat.completion',
					created: 1,
					model: 'm',
					choices: [
						{
							index: 0,
							message,
							finish_reason: reply.finishReason ?? (message.tool_calls ? 'tool_calls' : 'stop')
						}
					],
					usage: reply.usage ?? { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 }
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);
		})
	);
	return sent;
}

const ops = () => new AiOperations({ apiKey: 'sk-test', model: 'gpt-4o-mini', providerType: 'openai' });

describe('AiOperations — Chat Completions for every model', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it.each(['gpt-5.6', 'gpt-5.1-codex', 'gpt-5.2-pro', 'openai/gpt-5.1-codex'])(
		'sends %s to /chat/completions and returns its text',
		async (model) => {
			const sent = stubChatCompletions({ role: 'assistant', content: 'OK' });

			const response = await ops().createChatCompletion({ model, messages: [{ role: 'user', content: 'hi' }] });

			expect(sent).toHaveLength(1);
			expect(sent[0].url).toMatch(/\/chat\/completions$/);
			expect(sent[0].body.messages).toEqual([{ role: 'user', content: 'hi' }]);
			expect(response.choices[0].message.content).toBe('OK');
			expect(response.usage).toEqual({ promptTokens: 3, completionTokens: 2, totalTokens: 5 });
		}
	);

	it('sends the tools and tool_choice as written and maps the tool call back', async () => {
		const sent = stubChatCompletions({
			role: 'assistant',
			content: null,
			tool_calls: [
				{ id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Paris"}' } }
			]
		});
		const parameters = { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] };

		const response = await ops().createChatCompletion({
			messages: [{ role: 'user', content: 'weather?' }],
			tools: [{ type: 'function', function: { name: 'get_weather', description: 'Weather', parameters } }],
			toolChoice: 'required'
		});

		expect(sent[0].body.tools).toEqual([
			{ type: 'function', function: { name: 'get_weather', description: 'Weather', parameters } }
		]);
		expect(sent[0].body.tool_choice).toBe('required');
		expect(response.choices[0].finishReason).toBe('tool_calls');
		expect(response.choices[0].message.toolCalls).toEqual([
			{ id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Paris"}' } }
		]);
	});

	// The PR reviewer's "no readable output" (2026-11-12): OpenRouter's
	// nvidia/nemotron-3.5-super-vl:free spent its whole 4096-token budget
	// reasoning, so the reply was empty with finish_reason "length", and this
	// reported "stop" — an empty answer looked like a finished one.
	it('reports the provider’s finish_reason "length" when the output budget ran out', async () => {
		stubChatCompletions(
			{ role: 'assistant', content: '', reasoning: 'Let me look at the diff first…' },
			{ finishReason: 'length', usage: { prompt_tokens: 12674, completion_tokens: 4096, total_tokens: 16770 } }
		);

		const response = await ops().createChatCompletion({
			model: 'nvidia/nemotron-3.5-super-vl:free',
			messages: [{ role: 'user', content: 'review this' }]
		});

		expect(response.choices[0].finishReason).toBe('length');
		expect(response.choices[0].message.content).toBe('');
		expect(response.usage?.completionTokens).toBe(4096);
	});

	it.each([
		['stop', 'stop'],
		['content_filter', 'content_filter'],
		['max_tokens', 'length'],
		// OpenRouter: the upstream failed mid-answer, so the text is partial.
		['error', null],
		['something_new', 'stop']
	])('maps finish_reason "%s" to "%s"', async (raw, expected) => {
		stubChatCompletions({ role: 'assistant', content: 'OK' }, { finishReason: raw });

		const response = await ops().createChatCompletion({ messages: [{ role: 'user', content: 'hi' }] });

		expect(response.choices[0].finishReason).toBe(expected);
	});

	describe('createStreamingChatCompletion', () => {
		function stubStreamingChatCompletions(events: Array<Record<string, unknown>>): Sent[] {
			const sent: Sent[] = [];
			const sse = [...events.map((e) => `data: ${JSON.stringify(e)}\n\n`), 'data: [DONE]\n\n'].join('');
			vi.stubGlobal(
				'fetch',
				vi.fn(async (url: unknown, init: { body: string }) => {
					sent.push({ url: String(url), body: JSON.parse(init.body) });
					return new Response(sse, {
						status: 200,
						headers: { 'content-type': 'text/event-stream' }
					});
				})
			);
			return sent;
		}

		it('yields a final usage-only chunk and preserves finish_reason from the stream', async () => {
			stubStreamingChatCompletions([
				{
					id: 'c1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'gpt-4o-mini',
					choices: [{ index: 0, delta: { role: 'assistant', content: 'Hel' }, finish_reason: null }]
				},
				{
					id: 'c1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'gpt-4o-mini',
					choices: [{ index: 0, delta: { content: 'lo' }, finish_reason: 'length' }]
				},
				{
					id: 'c1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'gpt-4o-mini',
					choices: [],
					usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 }
				}
			]);

			const chunks = [];
			for await (const chunk of ops().createStreamingChatCompletion({
				messages: [{ role: 'user', content: 'hi' }]
			})) {
				chunks.push(chunk);
			}

			const contentChunks = chunks.filter((c) => c.choices.length > 0);
			const usageChunks = chunks.filter((c) => c.choices.length === 0 && c.usage);

			expect(contentChunks[contentChunks.length - 1]?.choices[0]?.finishReason).toBe('length');
			expect(usageChunks).toHaveLength(1);
			expect(usageChunks[0]?.usage).toEqual({
				promptTokens: 1200,
				completionTokens: 300,
				totalTokens: 1500
			});
		});

		it('does not emit a usage chunk when the provider omits usage', async () => {
			stubStreamingChatCompletions([
				{
					id: 'c1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'gpt-4o-mini',
					choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }]
				}
			]);

			const chunks = [];
			for await (const chunk of ops().createStreamingChatCompletion({
				messages: [{ role: 'user', content: 'hi' }]
			})) {
				chunks.push(chunk);
			}

			expect(chunks.filter((c) => c.choices.length === 0 && c.usage)).toHaveLength(0);
			expect(chunks[chunks.length - 1]?.choices[0]?.finishReason).toBe('stop');
		});
	});
});
