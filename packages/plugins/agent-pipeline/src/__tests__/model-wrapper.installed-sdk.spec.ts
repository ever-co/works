/**
 * The pipeline's model, built as `agent-generation.ts` builds it, through the installed `ai` and
 * `@ai-sdk/openai-compatible`, against a local HTTP server that answers like an OpenAI-compatible
 * provider. The other pipeline specs mock the provider, so only this suite sees an SDK update that
 * changes the request or the streamed answer.
 */
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { streamText, type ModelMessage } from 'ai';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalApi, type LocalApi, type LocalApiReply, type LocalApiRequest } from '@ever-works/plugin/testing';
import { wrapReasoningFilteredModel } from '../utils/model-wrapper.js';

const REFUSED_KEY = 'refused-key';

function chunk(delta: Record<string, unknown>, finishReason: string | null): string {
	const body = {
		id: 'chat-1',
		object: 'chat.completion.chunk',
		created: 1_900_000_000,
		model: 'seed-model',
		choices: [{ index: 0, delta, finish_reason: finishReason }]
	};
	return `data: ${JSON.stringify(body)}\n\n`;
}

const STREAMED_ANSWER =
	chunk({ role: 'assistant', content: 'Seedlings ' }, null) +
	chunk({ content: 'are up.' }, null) +
	chunk({}, 'stop') +
	'data: [DONE]\n\n';

function answer(request: LocalApiRequest): LocalApiReply {
	if (request.headers.authorization === `Bearer ${REFUSED_KEY}`) {
		return { status: 401, body: { error: { message: 'Invalid API key', type: 'invalid_request_error' } } };
	}
	if (request.method === 'POST' && request.path === '/v1/chat/completions') {
		return { body: STREAMED_ANSWER, headers: { 'content-type': 'text/event-stream' } };
	}
	return { status: 404, body: { error: { message: 'Not found' } } };
}

const HISTORY: ModelMessage[] = [
	{ role: 'user', content: 'How many trays did we order?' },
	{
		role: 'assistant',
		content: [
			{ type: 'reasoning', text: 'The order sheet lists twelve trays.' },
			{ type: 'text', text: 'Twelve trays.' }
		]
	},
	{ role: 'user', content: 'Are the seedlings up?' }
];

describe('the pipeline model through the installed AI SDK', () => {
	let api: LocalApi;

	beforeEach(async () => {
		api = await startLocalApi(answer);
	});

	afterEach(async () => {
		await api.close();
	});

	function modelFor(apiKey: string) {
		const provider = createOpenAICompatible({ name: 'local-provider', baseURL: `${api.url}/v1`, apiKey });
		return wrapReasoningFilteredModel(provider('seed-model'));
	}

	it('streams the answer and leaves earlier reasoning out of the request', async () => {
		const result = streamText({ model: modelFor('test-key'), messages: HISTORY });

		expect(await result.text).toBe('Seedlings are up.');
		const [request] = api.requests;
		expect(request.headers.authorization).toBe('Bearer test-key');
		const sent = request.json as { model: string; stream: boolean; messages: Array<Record<string, unknown>> };
		expect(sent.model).toBe('seed-model');
		expect(sent.stream).toBe(true);
		expect(sent.messages[1]).toMatchObject({ role: 'assistant', content: 'Twelve trays.' });
		expect(JSON.stringify(sent.messages)).not.toContain('The order sheet lists twelve trays.');
	});

	it('reports the status the provider gives when it refuses the key', async () => {
		const result = streamText({ model: modelFor(REFUSED_KEY), messages: HISTORY, onError: () => undefined });

		const errors: unknown[] = [];
		for await (const part of result.fullStream) {
			if (part.type === 'error') {
				errors.push(part.error);
			}
		}

		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatchObject({ statusCode: 401 });
		expect(api.requests).toHaveLength(1);
	});
});
