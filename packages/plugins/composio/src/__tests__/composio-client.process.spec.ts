/**
 * The client through the installed `@composio/core`, not the double of `composio-client.spec.ts`:
 * creating it must leave the server's process listeners alone and send nothing on its own.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComposioClient } from '../utils/composio-client.js';

const PROCESS_EVENTS = ['SIGTERM', 'SIGINT', 'uncaughtException', 'unhandledRejection', 'beforeExit', 'exit'] as const;

function listenerCounts(): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const event of PROCESS_EVENTS) {
		counts[event] = process.listenerCount(event);
	}
	return counts;
}

const logger = { log: () => undefined, warn: () => undefined };

describe('the Composio client through the installed SDK', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('leaves the process listeners alone and sends nothing when it is created', async () => {
		const sent = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
		const before = listenerCounts();

		new ComposioClient({ apiKey: 'test-key', baseUrl: 'http://127.0.0.1:9', logger });
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(listenerCounts()).toEqual(before);
		expect(sent).not.toHaveBeenCalled();
	});
});
