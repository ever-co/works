import type { AiProviderFetch, PluginSettings } from '@ever-works/plugin';
import { isFreeModelId } from './retired-model';

/** The setting that turns the free-model fallback off (`false`); anything else leaves it on. */
export const FREE_MODEL_FALLBACK_SETTING = 'freeModelFallback';

/** The setting with the free models to try, in order, separated by commas. */
export const FREE_FALLBACK_MODELS_SETTING = 'freeFallbackModels';

/** OpenRouter's own router over its free models: it picks one that can do what the call needs. */
const FREE_ROUTER = 'openrouter/free';

/**
 * Listed on https://openrouter.ai/api/v1/models on 2026-12-25 with tool calls and structured
 * outputs. The free list changes: a model that is gone is passed over, and the router comes last.
 */
export const DEFAULT_FREE_FALLBACK_MODELS = `z-ai/glm-5.3:free,nvidia/nemotron-3.5-super-vl:free,${FREE_ROUTER}`;

const PAYMENT_REQUIRED = 402;

function isFree(model: string): boolean {
	return model === FREE_ROUTER || isFreeModelId(model);
}

/** The free models to try. A paid id in the setting is left out: it could only fail the same way. */
export function freeFallbackModels(settings: PluginSettings | undefined): string[] {
	if (settings?.[FREE_MODEL_FALLBACK_SETTING] === false) return [];
	const configured = settings?.[FREE_FALLBACK_MODELS_SETTING];
	const list = typeof configured === 'string' && configured.trim() ? configured : DEFAULT_FREE_FALLBACK_MODELS;
	const models = list.split(',').map((model) => model.trim());
	return [...new Set(models.filter(isFree))];
}

interface ChatRequest {
	model: string;
	messages: unknown[];
}

/** The chat request in `init`, or null for every other call (the model list, an embedding). */
function readChatRequest(init: RequestInit | undefined): ChatRequest | null {
	if (typeof init?.body !== 'string') return null;
	try {
		const body = JSON.parse(init.body) as Partial<ChatRequest> | null;
		const isChat = typeof body?.model === 'string' && Array.isArray(body.messages);
		return isChat ? (body as ChatRequest) : null;
	} catch {
		return null;
	}
}

export interface FreeFallbackOptions {
	/** The free models to try, in order. */
	readonly models: readonly string[];
	/** Told when a free model answered in place of the paid one. */
	readonly onFallback: (paidModel: string, freeModel: string) => void;
}

/**
 * A `fetch` for chat calls that repeats a call on a free model when OpenRouter answers that the
 * account has no credit for it (402). Nothing of the answer has been sent on by then, so a stream
 * can be repeated as well. When no free model answers either, the caller gets the first answer:
 * "no credit" is what has to be repaired.
 */
export function createFreeFallbackFetch({ models, onFallback }: FreeFallbackOptions): AiProviderFetch {
	return async (input, init) => {
		const answer = await fetch(input, init);
		if (answer.status !== PAYMENT_REQUIRED) return answer;
		const request = readChatRequest(init);
		if (!request || isFree(request.model)) return answer;

		for (const model of models) {
			const freeAnswer = await askFreeModel(input, init, { ...request, model });
			if (freeAnswer?.ok) {
				onFallback(request.model, model);
				await answer.body?.cancel();
				return freeAnswer;
			}
			await freeAnswer?.body?.cancel();
			// An account in debt is refused on free models too.
			if (freeAnswer?.status === PAYMENT_REQUIRED) break;
		}
		return answer;
	};
}

/** The answer of a free model, or null when it could not be reached. A cancelled call stays cancelled. */
async function askFreeModel(
	input: string | URL | Request,
	init: RequestInit | undefined,
	request: ChatRequest
): Promise<Response | null> {
	try {
		return await fetch(input, { ...init, body: JSON.stringify(request) });
	} catch (error) {
		if (init?.signal?.aborted) throw error;
		return null;
	}
}
