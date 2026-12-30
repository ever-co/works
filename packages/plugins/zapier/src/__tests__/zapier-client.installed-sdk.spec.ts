/**
 * The client through the installed `@zapier/zapier-sdk`, against a local HTTP server that answers
 * like the Zapier API. `zapier-client.spec.ts` replaces the SDK with a double, so only this suite
 * sees an SDK update that changes how an action is looked up, started, read or refused.
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ZapierActionRef } from '../types.js';
import { ZapierClient } from '../utils/zapier-client.js';

const IMPLEMENTATION = 'SlackCLIAPI@1.21.1';

const REF: ZapierActionRef = {
	appKey: 'slack',
	actionType: 'write',
	actionKey: 'channel_message',
	authenticationId: '42'
};

const APP = { id: IMPLEMENTATION, name: 'Slack', slug: 'slack', description: 'Team chat' };

const ACTION = {
	id: 'core:12',
	key: 'channel_message',
	type: 'write',
	name: 'Send Channel Message',
	description: 'Posts a message to a channel.',
	is_hidden: false
};

const logger = { log: vi.fn(), warn: vi.fn() };

type RunRead = (request: LocalApiRequest) => LocalApiReply;

const finishedRun: RunRead = () => ({
	body: { data: { id: 'run-1', status: 'success', results: [{ ts: '1719.01' }], errors: [] } }
});

function zapierApi(readRun: RunRead): (request: LocalApiRequest) => LocalApiReply {
	return (request) => {
		if (request.path === '/oauth/token/') {
			return { body: { access_token: 'exchanged-token', token_type: 'Bearer', expires_in: 3600 } };
		}
		if (request.path === '/api/v0/sdk/zapier/api/v4/implementations-meta/lookup/') {
			return { body: { results: [APP], next: null } };
		}
		if (request.path === '/api/v0/sdk/zapier/api/v4/implementations/') {
			return { body: { results: [{ selected_api: IMPLEMENTATION, actions: [ACTION] }] } };
		}
		if (request.path === '/api/v0/sdk/zapier/api/actions/v1/runs') {
			return { body: { data: { id: 'run-1' } } };
		}
		if (request.path === '/actions/v2/runs/run-1') {
			return readRun(request);
		}
		return { status: 404, body: { errors: [{ status: 404, code: 'not_found', title: 'Not Found' }] } };
	};
}

describe('ZapierClient through the installed Zapier SDK', () => {
	let api: LocalApi;
	let outside: ReturnType<typeof refuseOutsideHosts>;

	beforeEach(() => {
		vi.stubEnv('ZAPIER_BASE_URL', '');
		vi.stubEnv('ZAPIER_CREDENTIALS_BASE_URL', '');
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	});

	afterEach(async () => {
		outside.restore();
		await api.close();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		outside = refuseOutsideHosts();
	}

	it('checks the action, then runs it with the token and reads its records', async () => {
		await serve(zapierApi(finishedRun));
		const client = new ZapierClient({ accessToken: 'test-token', baseUrl: api.url, logger });

		const action = await client.validateAction(REF);
		const result = await client.executeAction(REF, { text: 'Seed swap on Saturday' }, { timeoutMs: 5000 });

		expect(action).toMatchObject({ key: 'channel_message', action_type: 'write' });
		expect(result.data).toEqual([{ ts: '1719.01' }]);
		const started = api.requests.find((request) => request.method === 'POST');
		expect(started?.path).toBe('/api/v0/sdk/zapier/api/actions/v1/runs');
		expect(started?.json).toEqual({
			data: {
				selected_api: IMPLEMENTATION,
				action_id: 'core:12',
				action_key: 'channel_message',
				action_type: 'write',
				inputs: { text: 'Seed swap on Saturday' },
				authentication_id: '42'
			}
		});
		const authorizations = new Set(api.requests.map((request) => request.headers.authorization));
		expect([...authorizations]).toEqual(['Bearer test-token']);
		expect(outside.refused).toEqual([]);
	});

	it('exchanges the client credentials for a token before the first call', async () => {
		await serve(zapierApi(finishedRun));
		const client = new ZapierClient({
			credentials: { clientId: 'garden-client', clientSecret: 'garden-secret' },
			baseUrl: api.url,
			logger
		});

		await client.validateAction(REF);

		const [exchange, ...calls] = api.requests;
		expect(exchange.method).toBe('POST');
		expect(exchange.path).toBe('/oauth/token/');
		const form = new URLSearchParams(exchange.rawBody);
		expect(form.get('grant_type')).toBe('client_credentials');
		expect(form.get('client_id')).toBe('garden-client');
		expect(form.get('client_secret')).toBe('garden-secret');
		expect(calls.length).toBeGreaterThan(0);
		for (const call of calls) {
			expect(call.headers.authorization).toBe('Bearer exchanged-token');
		}
	});

	it('says the credentials are invalid when Zapier refuses the token', async () => {
		await serve(() => ({
			status: 401,
			body: { errors: [{ status: 401, code: 'authentication_failed', title: 'Unauthorized' }] }
		}));
		const client = new ZapierClient({ accessToken: 'revoked-token', baseUrl: api.url, logger });

		await expect(client.validateAction(REF)).rejects.toThrow('Zapier credentials are invalid or expired.');
	});

	it('reports the error of a run that failed in the app', async () => {
		await serve(
			zapierApi(() => ({
				body: {
					data: {
						id: 'run-1',
						status: 'error',
						results: [],
						errors: [
							{ code: 'app_error', title: 'Channel not found', detail: 'There is no #seeds channel.' }
						]
					}
				}
			}))
		);
		const client = new ZapierClient({ accessToken: 'test-token', baseUrl: api.url, logger });

		const running = client.executeAction(REF, { text: 'Seed swap on Saturday' }, { timeoutMs: 5000 });

		await expect(running).rejects.toThrow(
			'Zapier action failed: Action execution failed: There is no #seeds channel.'
		);
	});
});
