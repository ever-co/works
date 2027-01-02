/**
 * "Test connection" through the installed `@zapier/zapier-sdk`, with `fetch` answering like Zapier:
 * the token endpoint takes only the current secret, and the app has one action.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTokenCache, injectCliLogin } from '@zapier/zapier-sdk';
import { ZapierPlugin } from '../zapier.plugin.js';

const CURRENT_SECRET = 'secret-1';

const settings = (clientSecret: string): Record<string, unknown> => ({
	clientId: 'client-1',
	clientSecret,
	defaultAppKey: 'GardenSheetsCLIAPI',
	defaultActionType: 'write',
	defaultActionKey: 'add_row'
});

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function answerLikeZapier(input: string | URL | Request, init?: RequestInit): Response {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (url.pathname.endsWith('/oauth/token/')) {
		const form = new URLSearchParams(String(init?.body ?? ''));
		if (form.get('client_secret') !== CURRENT_SECRET) {
			return json({ error: 'invalid_client' }, 401);
		}
		return json({ access_token: 'token-1', expires_in: 3600, token_type: 'Bearer' });
	}
	if (url.pathname.includes('/implementations/')) {
		return json({
			results: [
				{
					selected_api: 'GardenSheetsCLIAPI@1.0.0',
					actions: [{ key: 'add_row', type: 'write', name: 'Add Row', description: 'Adds a row.' }]
				}
			]
		});
	}
	return json({ errors: ['not found'] }, 404);
}

describe('Zapier "Test connection"', () => {
	beforeEach(() => {
		clearTokenCache();
		// A server without the development CLI, so no token goes to this machine's credential store.
		injectCliLogin({ getToken: async () => undefined });
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => answerLikeZapier(input, init));
	});

	afterEach(() => {
		vi.restoreAllMocks();
		clearTokenCache();
	});

	it('refuses a replaced client secret while a token for the earlier one is still remembered', async () => {
		const plugin = new ZapierPlugin();

		const withCurrentSecret = await plugin.validateConnection(settings(CURRENT_SECRET));
		const withReplacedSecret = await plugin.validateConnection(settings('replaced-secret'));

		expect(withCurrentSecret.success).toBe(true);
		expect(withReplacedSecret.success).toBe(false);
	});
});
