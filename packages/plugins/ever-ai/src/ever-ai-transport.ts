import { EVER_AI_HOST_ANSWER_HEADER } from '@ever-works/contracts';
import type { AiProviderFetch, EverAiServiceRef } from '@ever-works/plugin';
import { rebuildAnswer, statusOfStreamError } from './answer';
import { prepareChatRequest } from './request';
import { CREDITS_HELD, classifyRefusal, refusalCode, refusalCredits, unreachable, type Refusal } from './refusal';
import { tapStreamUsage, usageOfAnswer, type EverAiUsage } from './usage';

/**
 * The Ever AI TRANSPORT: the `fetch` an OpenAI-compatible client (LangChain's
 * OpenAI client, the AI SDK's) is configured with, that carries each chat
 * completion request to Ever Platform through the host's Ever AI service — and
 * nowhere else.
 *
 * The client is pointed at a placeholder origin ({@link EVER_AI_BASE_URL},
 * `.invalid` by RFC 6761, never resolvable) with a placeholder key (not a
 * secret: the host adds the installation's credential itself). The transport:
 *
 *   - brings the request within what Ever Platform accepts (`request.ts`),
 *     and always asks Ever Platform for a stream with its usage chunk: a
 *     whole answer has a shorter budget there and sends nothing until it is
 *     done, so a long one would time out where a stream is kept open;
 *   - answers a stream as it came to a caller that asked for one, and
 *     rebuilds the whole answer for one that did not (`answer.ts`); either
 *     way it notes the usage (the credits debited);
 *   - turns every refusal into ONE answer no client retries (`404`,
 *     `ever_ai_unavailable`) and notes why on the call ({@link EverAiCall}),
 *     telling the host when Ever AI is not available for now: the plugin
 *     then throws, and the AI facade answers with the installation's own keys;
 *   - never lets a call Ever Platform debits go to the own keys as well: a
 *     failure after the call started (`error.credits`, an error in the
 *     stream, a stream cut before its end) is noted as failed, and the plugin
 *     throws an error the facade does not fall back on;
 *   - tells the host about every request it did not answer (Settings shows
 *     the last one).
 *
 * It never logs a prompt or an answer.
 */

export const EVER_AI_ORIGIN = 'https://ever-ai.invalid';
export const EVER_AI_BASE_URL = `${EVER_AI_ORIGIN}/v1`;
/** The key clients are configured with. Not a secret: the transport never sends it anywhere. */
export const EVER_AI_API_KEY = 'ever-ai';

/**
 * How long a whole answer rebuilt from a stream may take: past Ever
 * Platform's own budget for one call (`EVER_AI_TIMEOUT_S`, 120 s by default,
 * the endpoint giving up 5 s after it), so its answer, or its error and what
 * it debited, arrives first.
 */
export const EVER_AI_ANSWER_DEADLINE_MS = 180_000;

/**
 * `429 credits_held`: the organization's own calls in flight hold the credits
 * this request needs; it has them. The request is sent again after the
 * answer's `Retry-After` (5 s from Ever Platform; 1 to 10 s kept, 5 s
 * without one), at most this many times, and never to the own keys.
 */
export const EVER_AI_CREDITS_HELD_RETRIES = 3;
const CREDITS_HELD_DEFAULT_MS = 5_000;
const CREDITS_HELD_MAX_MS = 10_000;

/**
 * What one call learned: the refusal that ended it, the failure Ever Platform
 * debits, or the usage of its answer.
 */
export class EverAiCall {
	refusal: Refusal | null = null;
	/**
	 * The call could not be served and is not sent to the own keys: Ever Platform
	 * started it and debits it (`credits`, when it said), or (`debited: false`)
	 * the organization's calls in flight held the credits it needed.
	 */
	failed: { readonly code?: string; readonly credits?: number; readonly debited?: false } | null = null;
	usage: EverAiUsage | null = null;
	/** The answer is whole, but the stream ended before its usage: Ever Platform debits it, how much is unknown. */
	usageUnknown = false;
}

export interface EverAiFetchOptions {
	/** The host's Ever AI service; absent where the process has no connection to Ever Platform. */
	readonly service: EverAiServiceRef | undefined;
	/** The default model, for a request that names none. */
	readonly model?: string;
	/** Where the call's outcome is noted. */
	readonly call: EverAiCall;
	/** Waits before a request is sent again (`credits_held`); tests pass their own. */
	readonly pause?: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
}

/** Waits `ms`, or rejects at once when the caller aborts. */
function pauseFor(ms: number, signal: AbortSignal | undefined): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(abortError());
			return;
		}
		const onAbort = () => {
			clearTimeout(timer);
			reject(abortError());
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

/** How long to wait before a `credits_held` request is sent again: its `Retry-After`, 1 to 10 s. */
function heldDelayMs(retryAfter: string | null): number {
	const seconds = retryAfter && /^\d+$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : Number.NaN;
	if (!Number.isFinite(seconds)) return CREDITS_HELD_DEFAULT_MS;
	return Math.min(CREDITS_HELD_MAX_MS, Math.max(1_000, seconds * 1000));
}

/** Whether Ever Platform (not the host) answered `429 credits_held`. Reads a copy of the body. */
async function isCreditsHeld(response: Response): Promise<boolean> {
	if (response.status !== 429 || response.headers.has(EVER_AI_HOST_ANSWER_HEADER)) return false;
	const text = await response
		.clone()
		.text()
		.catch(() => '');
	return refusalCode(text) === CREDITS_HELD;
}

/**
 * The credits a stream's error says were debited: only a positive `credits`,
 * and never for `unsupported_by_model` (refused before the model answered).
 */
function debitedCredits(code: string | undefined, credits: unknown): number | undefined {
	if (code === 'unsupported_by_model') return undefined;
	return typeof credits === 'number' && Number.isFinite(credits) && credits > 0 ? credits : undefined;
}

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** The one answer a refusal becomes: a status neither the OpenAI client nor LangChain retries. */
function unavailableResponse(refusal: Refusal): Response {
	return json(404, {
		error: {
			message: `Ever AI is not available (${refusal.reason})`,
			type: 'ever_ai_unavailable',
			code: 'ever_ai_unavailable'
		}
	});
}

function abortError(): Error {
	const error = new Error('The operation was aborted.');
	error.name = 'AbortError';
	return error;
}

async function readBody(input: string | URL | Request, init: RequestInit | undefined): Promise<string | null> {
	const body = init?.body ?? (input instanceof Request ? await input.clone().text() : null);
	if (body === null || body === undefined) return null;
	if (typeof body === 'string') return body;
	if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
	if (ArrayBuffer.isView(body)) return new TextDecoder().decode(body as ArrayBufferView);
	return new Response(body as BodyInit).text();
}

/** The `fetch` that carries an OpenAI-compatible client's chat completions to Ever Platform. */
export function createEverAiFetch(options: EverAiFetchOptions): AiProviderFetch {
	const { call } = options;
	const refuse = (refusal: Refusal): Response => {
		call.refusal = refusal;
		// The host's own answer: it holds the reason already, and telling it back would renew it.
		if (refusal.remember && !refusal.fromHost) {
			options.service?.refused(refusal.reason, refusal.until, refusal.detail);
		}
		options.service?.notAnswered({
			reason: refusal.reason,
			...(refusal.code === undefined ? {} : { code: refusal.code }),
			ownKeys: true
		});
		return unavailableResponse(refusal);
	};
	/** A call Ever Platform started and debits: failed, never sent to the own keys as well. */
	const fail = (code: string | undefined, credits: number | undefined): Response => {
		call.failed = { ...(code === undefined ? {} : { code }), ...(credits === undefined ? {} : { credits }) };
		options.service?.notAnswered({
			reason: 'refused',
			...(code === undefined ? {} : { code }),
			ownKeys: false,
			...(credits === undefined ? {} : { credits })
		});
		return json(404, {
			error: { message: 'Ever AI could not finish this answer', type: 'ever_ai_failed', code: 'ever_ai_failed' }
		});
	};

	/** Still `credits_held` after the retries: not taken now, nothing debited, not sent to the own keys. */
	const held = (): Response => {
		call.failed = { code: CREDITS_HELD, debited: false };
		options.service?.notAnswered({
			reason: 'credits_held',
			code: CREDITS_HELD,
			ownKeys: false,
			debited: false
		});
		return json(404, {
			error: {
				message: 'Ever AI could not take this request now',
				type: 'ever_ai_failed',
				code: 'ever_ai_failed'
			}
		});
	};

	return async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (url.origin !== EVER_AI_ORIGIN) {
			// Never a network call of its own: this transport only understands its own origin.
			throw new TypeError(`The Ever AI transport does not send requests to ${url.origin}`);
		}
		const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
		const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined) ?? undefined;
		if (signal?.aborted) throw abortError();

		const path = url.pathname.replace(/\/+$/, '');
		if (method !== 'POST' || !path.endsWith('/chat/completions')) {
			return json(404, {
				error: {
					message: `Ever AI serves no ${method} ${url.pathname}`,
					type: 'invalid_request_error',
					code: 'not_found'
				}
			});
		}

		const service = options.service;
		if (!service) return refuse({ reason: 'not_connected', remember: false });

		const text = await readBody(input, init);
		let parsed: unknown;
		try {
			parsed = text ? JSON.parse(text) : null;
		} catch {
			parsed = null;
		}
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return json(400, {
				error: {
					message: 'The request body is not a JSON object',
					type: 'invalid_request_error',
					code: 'invalid_json'
				}
			});
		}
		const prepared = prepareChatRequest(parsed as Record<string, unknown>, options.model);
		if (prepared.unservable) {
			// Ever Platform would refuse it as asked: this request only goes to the own keys.
			return refuse({ reason: 'refused', remember: false, code: prepared.unservable });
		}

		const sent = JSON.stringify(prepared.body);
		let response: Response;
		try {
			response = await service.send({ body: sent, stream: true, ...(signal ? { signal } : {}) });
			// The organization's own calls in flight hold the credits it needs: it has them, so it is
			// sent again after the delay, never to the own keys.
			for (let retry = 0; await isCreditsHeld(response); retry++) {
				if (retry >= EVER_AI_CREDITS_HELD_RETRIES) {
					await response.body?.cancel().catch(() => undefined);
					return held();
				}
				const delay = heldDelayMs(response.headers.get('retry-after'));
				await response.body?.cancel().catch(() => undefined);
				await (options.pause ?? pauseFor)(delay, signal);
				response = await service.send({ body: sent, stream: true, ...(signal ? { signal } : {}) });
			}
		} catch (error) {
			if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw abortError();
			return refuse(unreachable());
		}

		if (response.status < 200 || response.status >= 300) {
			const bodyText = await response.text().catch(() => '');
			// Debited for a call that had started (a 502, a 504): not paid a second time by the own keys.
			const debited = refusalCredits(bodyText);
			if (debited !== undefined) return fail(refusalCode(bodyText), debited);
			const refusal = classifyRefusal(response.status, bodyText, Date.now(), response.headers.get('retry-after'));
			return refuse(response.headers.has(EVER_AI_HOST_ANSWER_HEADER) ? { ...refusal, fromHost: true } : refusal);
		}

		const contentType = response.headers.get('content-type') ?? '';
		if (contentType.includes('text/event-stream') && response.body) {
			if (prepared.stream) {
				const body = tapStreamUsage(
					response.body,
					(usage) => {
						call.usage = usage;
					},
					(error, answerStarted) => {
						const code = typeof error.code === 'string' ? error.code : undefined;
						const credits = debitedCredits(code, error.credits);
						if (credits !== undefined) {
							// Debited for what the call used: failed, never sent to the own keys as well.
							call.failed = { ...(code === undefined ? {} : { code }), credits };
							options.service?.notAnswered({
								reason: 'refused',
								...(code === undefined ? {} : { code }),
								ownKeys: false,
								credits
							});
							return;
						}
						// Nothing debited (`unsupported_by_model`, a model that could not be reached, ...):
						// a refusal, as Ever Platform would answer it without a stream.
						const refusal = classifyRefusal(statusOfStreamError(code), JSON.stringify({ error }));
						if (!answerStarted) {
							// Nothing of the answer reached the caller: the own keys answer it.
							refuse(refusal);
							return;
						}
						call.refusal = refusal;
						if (refusal.remember) options.service?.refused(refusal.reason, refusal.until, refusal.detail);
						options.service?.notAnswered({
							reason: refusal.reason,
							...(code === undefined ? {} : { code }),
							ownKeys: false,
							debited: false
						});
					}
				);
				return new Response(body, {
					status: response.status,
					headers: { 'content-type': contentType, 'cache-control': 'no-cache' }
				});
			}
			// The caller wants a whole answer: rebuilt from the stream.
			const rebuilt = await rebuildAnswer(response.body, {
				deadlineMs: EVER_AI_ANSWER_DEADLINE_MS,
				...(signal ? { signal } : {})
			});
			if (rebuilt.kind === 'answer') {
				call.usage = rebuilt.usage ?? call.usage;
				if (!rebuilt.usage) call.usageUnknown = true;
				return new Response(rebuilt.body, { status: 200, headers: { 'content-type': 'application/json' } });
			}
			if (rebuilt.kind === 'failed') {
				// Debited for what the call used: failed. Else what Ever Platform would have answered
				// without a stream (`504 model_timeout` with nothing debited, ...).
				if (rebuilt.credits !== undefined) return fail(refusalCode(rebuilt.body), rebuilt.credits);
				return refuse(classifyRefusal(rebuilt.status, rebuilt.body));
			}
			// Cut before its end: Ever Platform takes a call it started to its end and debits it.
			call.usage = rebuilt.usage ?? call.usage;
			return fail('answer_incomplete', rebuilt.usage?.credits);
		}
		// A whole answer (a server that answered without a stream): as it came.
		const bodyText = await response.text();
		call.usage = usageOfAnswer(bodyText) ?? call.usage;
		// Headers of its own: the body was decoded already, so the original encoding and length no longer hold.
		return new Response(bodyText, {
			status: response.status,
			headers: { 'content-type': contentType || 'application/json' }
		});
	};
}
