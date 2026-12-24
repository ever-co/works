/**
 * `AnthropicManagedAgentsClient` through the installed `@anthropic-ai/sdk`, against a local HTTP
 * server that answers like the Anthropic API. The other client specs mock the SDK, so only this
 * suite sees an SDK update that changes a call or an answer.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalApi, type LocalApi, type LocalApiReply, type LocalApiRequest } from '@ever-works/plugin/testing';
import { AnthropicManagedAgentsClient } from './managed-agents-client.js';

const REFUSED_KEY = 'refused-key';

/** The key as the client sends it: in `x-api-key`, or as a bearer token, which 1.17 uses. */
function sentKey(request: LocalApiRequest): string {
	const apiKey = request.headers['x-api-key'];
	if (typeof apiKey === 'string') {
		return apiKey;
	}
	const authorization = String(request.headers.authorization ?? '');
	return authorization.replace(/^Bearer /, '');
}

function answer(request: LocalApiRequest): LocalApiReply {
	if (sentKey(request) === REFUSED_KEY) {
		return {
			status: 401,
			body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }
		};
	}
	if (request.method === 'GET' && request.path === '/v1/agents') {
		return { body: { data: [], first_id: null, last_id: null, has_more: false } };
	}
	if (request.method === 'POST' && request.path === '/v1/agents') {
		return { body: { id: 'agent_1', type: 'agent', name: 'Seed order helper', version: 1 } };
	}
	return { status: 404, body: { type: 'error', error: { type: 'not_found_error', message: 'Not found' } } };
}

describe('AnthropicManagedAgentsClient through the installed Anthropic SDK', () => {
	let api: LocalApi;

	beforeEach(async () => {
		api = await startLocalApi(answer);
	});

	afterEach(async () => {
		await api.close();
	});

	it('checks access with a one-agent list and creates an agent with the agent toolset', async () => {
		const client = new AnthropicManagedAgentsClient('test-key', `${api.url}/v1`);

		await client.validateAccess();
		const created = await client.createAgent({
			name: 'Seed order helper',
			model: 'claude-sonnet-5-6',
			system: 'Answer questions about seed orders.'
		});

		expect(created).toEqual({ id: 'agent_1' });
		const [list, create] = api.requests;
		expect(list).toMatchObject({ method: 'GET', path: '/v1/agents' });
		expect(list.query.get('limit')).toBe('1');
		expect(sentKey(list)).toBe('test-key');
		expect(create).toMatchObject({
			method: 'POST',
			path: '/v1/agents',
			json: {
				name: 'Seed order helper',
				model: 'claude-sonnet-5-6',
				system: 'Answer questions about seed orders.',
				tools: [{ type: 'agent_toolset_20260401' }]
			}
		});
	});

	it('fails the access check with the status Anthropic gives when it refuses the key', async () => {
		const client = new AnthropicManagedAgentsClient(REFUSED_KEY, api.url);

		await expect(client.validateAccess()).rejects.toMatchObject({ status: 401 });
		expect(api.requests).toHaveLength(1);
	});
});
