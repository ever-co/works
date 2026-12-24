/**
 * The plugin through the installed `@perplexity-ai/perplexity_ai` SDK, against a local HTTP server
 * that answers like the Search API. `perplexity.plugin.spec.ts` replaces the SDK with a double, so
 * only this suite sees an SDK update that changes the request or the answer.
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { PerplexitySearchPlugin } from '../perplexity.plugin.js';

const SETTINGS = { apiKey: 'test-key' };

describe('PerplexitySearchPlugin through the installed Perplexity SDK', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		restoreFetch = refuseOutsideHosts({ redirect: { 'api.perplexity.ai': api.url } }).restore;
	}

	it('searches with the filters the plugin maps and reads the results', async () => {
		await serve(() => ({
			body: {
				id: 'search-1',
				results: [
					{
						title: 'Seed trays for spring',
						url: 'https://garden.example.com/trays',
						snippet: 'Twelve cells.'
					}
				]
			}
		}));

		const response = await new PerplexitySearchPlugin().search({
			query: 'seed trays',
			limit: 3,
			includeDomains: ['garden.example.com'],
			timeRange: 'week',
			settings: SETTINGS
		});

		expect(response.results).toEqual([
			{
				title: 'Seed trays for spring',
				url: 'https://garden.example.com/trays',
				snippet: 'Twelve cells.',
				position: 1,
				source: 'garden.example.com'
			}
		]);
		const [request] = api.requests;
		expect(request).toMatchObject({
			method: 'POST',
			path: '/search',
			json: {
				query: 'seed trays',
				max_results: 3,
				search_domain_filter: ['garden.example.com'],
				search_recency_filter: 'week'
			}
		});
		expect(request.headers.authorization).toBe('Bearer test-key');
	});

	it('reports a refused key when checking the connection', async () => {
		await serve(() => ({ status: 401, body: { error: { message: 'Invalid API key', type: 'invalid_api_key' } } }));

		const result = await new PerplexitySearchPlugin().validateConnection(SETTINGS);

		expect(result.success).toBe(false);
		expect(result.message).toContain('401');
		expect(api.requests).toHaveLength(1);
	});
});
