/**
 * The plugin through the installed `@langfuse/client`, against a local HTTP server that answers like
 * the Langfuse API. `langfuse.plugin.spec.ts` replaces the client with a double, so only this suite
 * sees an update that changes the prompt request, the answer the plugin reads, or the error text its
 * "not found" check depends on.
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { LangfusePlugin } from '../langfuse.plugin.js';

const SETTINGS = { publicKey: 'pk-lf-test', secretKey: 'sk-lf-test' };
const BASIC_AUTH = `Basic ${Buffer.from('pk-lf-test:sk-lf-test').toString('base64')}`;
const NOT_FOUND: LocalApiReply = { status: 404, body: { message: 'Prompt not found' } };

function textPrompt(name: string, prompt: string, version: number): LocalApiReply {
	return {
		body: {
			id: `prompt-${version}`,
			name,
			version,
			type: 'text',
			prompt,
			config: {},
			labels: ['production'],
			tags: [],
			commitMessage: null
		}
	};
}

describe('LangfusePlugin through the installed Langfuse client', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		restoreFetch = refuseOutsideHosts({ redirect: { 'cloud.langfuse.com': api.url } }).restore;
	}

	it('reads the text and version of the production prompt', async () => {
		await serve(() => textPrompt('item-summary', 'Summarise {{item}} in two sentences.', 7));

		const result = await new LangfusePlugin().getPrompt('item-summary', { settings: SETTINGS });

		expect(result).toEqual({ template: 'Summarise {{item}} in two sentences.', version: 7 });
		const [request] = api.requests;
		expect(request).toMatchObject({ method: 'GET', path: '/api/public/v2/prompts/item-summary' });
		expect(request.query.get('label')).toBe('production');
		expect(request.headers.authorization).toBe(BASIC_AUTH);
	});

	it('answers no prompt for a key Langfuse does not have', async () => {
		await serve(() => NOT_FOUND);

		const result = await new LangfusePlugin().getPrompt('missing-prompt', { settings: SETTINGS });

		expect(result).toBeNull();
		expect(api.requests).toHaveLength(1);
	});

	it('takes a missing test prompt as accepted keys when checking the connection', async () => {
		await serve(() => NOT_FOUND);

		const result = await new LangfusePlugin().validateConnection(SETTINGS);

		expect(result.success).toBe(true);
		expect(api.requests[0].path).toBe('/api/public/v2/prompts/__connection_test__');
	});

	it('reports refused keys when checking the connection', async () => {
		await serve(() => ({
			status: 401,
			body: { message: 'Invalid credentials. Confirm that you have used the correct host.' }
		}));

		const result = await new LangfusePlugin().validateConnection(SETTINGS);

		expect(result.success).toBe(false);
		expect(result.message).toContain('Invalid credentials');
		expect(api.requests).toHaveLength(1);
	});
});
