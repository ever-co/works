import { vi } from 'vitest';

export type Reply = { status: number; body: unknown } | { sse: unknown[] };

/** `{ error: { code, message } }`, as OpenRouter answers a request error. */
export const openRouterError = (status: number, message: string): Reply => ({
	status,
	body: { error: { code: status, message } }
});

export const completion = (model: string, content = 'hello'): Reply => ({
	status: 200,
	body: {
		id: 'gen-1',
		object: 'chat.completion',
		created: 1,
		model,
		choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
		usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 }
	}
});

export const streamOf = (model: string, parts: string[]): Reply => ({
	sse: parts.map((content, index) => ({
		id: 'gen-1',
		object: 'chat.completion.chunk',
		created: 1,
		model,
		choices: [
			{
				index: 0,
				delta: index === 0 ? { role: 'assistant', content } : { content },
				finish_reason: index === parts.length - 1 ? 'stop' : null
			}
		]
	}))
});

/** Answers each request with the next reply and records the model it asked for. */
export function mockOpenRouter(...replies: Reply[]) {
	const models: string[] = [];
	const fetchMock = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
		const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as { model?: string }) : {};
		models.push(String(body.model));
		const reply = replies.shift();
		if (!reply) throw new Error(`unexpected request #${models.length} (model ${body.model})`);
		if ('sse' in reply) {
			const text = reply.sse.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
			return new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });
		}
		return new Response(JSON.stringify(reply.body), {
			status: reply.status,
			headers: { 'content-type': 'application/json' }
		});
	});
	vi.stubGlobal('fetch', fetchMock);
	return { models, fetchMock };
}
