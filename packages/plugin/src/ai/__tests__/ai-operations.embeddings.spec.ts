import { afterEach, describe, expect, it, vi } from 'vitest';
import { isEmbeddingsNotSupportedError } from '../../contracts/capabilities/ai-provider.interface';
import { AiOperations } from '../ai-operations';

/**
 * A provider without an embedding model stays that way until someone changes its
 * configuration, while an outage passes. A caller has to tell the two apart, also when the
 * error comes from a plugin that bundles its own copy of this package.
 */

async function errorOf(call: Promise<unknown>): Promise<unknown> {
	return call.then(
		() => undefined,
		(error: unknown) => error
	);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('AiOperations: a provider without an embedding model', () => {
	it('says so with a code, before any request leaves', async () => {
		const request = vi.fn();
		vi.stubGlobal('fetch', request);
		const operations = new AiOperations({ apiKey: 'test', model: 'chat-only', providerType: 'openai' });

		const error = await errorOf(operations.createEmbedding({ input: ['The espresso costs 2.40.'] }));

		expect(isEmbeddingsNotSupportedError(error)).toBe(true);
		expect((error as Error).message).toBe('Embedding model must be specified in options or config');
		expect(request).not.toHaveBeenCalled();
	});

	it('recognises the error of another copy of the package by its code', () => {
		const fromAnotherBundle = Object.assign(new Error('no embeddings here'), {
			code: 'embeddings_not_supported'
		});

		expect(isEmbeddingsNotSupportedError(fromAnotherBundle)).toBe(true);
	});

	it.each([new Error('503 upstream unavailable'), { code: 'ECONNRESET' }, null, 'text'])(
		'does not take %p for it',
		(error) => {
			expect(isEmbeddingsNotSupportedError(error)).toBe(false);
		}
	);
});
