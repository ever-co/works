/**
 * The client through the installed `@zapier/zapier-sdk`, not the double of `zapier-client.spec.ts`:
 * creating it must leave the server's process listeners alone and send nothing on its own.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZapierClient } from '../utils/zapier-client.js';

const PROCESS_EVENTS = ['SIGTERM', 'SIGINT', 'uncaughtException', 'unhandledRejection', 'beforeExit', 'exit'] as const;

function listenerCounts(): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const event of PROCESS_EVENTS) {
		counts[event] = process.listenerCount(event);
	}
	return counts;
}

const logger = { log: () => undefined, warn: () => undefined };

describe('the Zapier client through the installed SDK', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		['an access token', { accessToken: 'test-token' }],
		['client credentials', { credentials: { clientId: 'client-1', clientSecret: 'secret-1' } }]
	])('leaves the process listeners alone and sends nothing when built with %s', async (_label, auth) => {
		const sent = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
		const before = listenerCounts();

		new ZapierClient({ ...auth, baseUrl: 'http://127.0.0.1:9', logger });
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(listenerCounts()).toEqual(before);
		expect(sent).not.toHaveBeenCalled();
	});
});
