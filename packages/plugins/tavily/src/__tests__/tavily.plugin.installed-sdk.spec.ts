/**
 * The plugin through the installed `@tavily/core` SDK, against a local HTTP server that answers like
 * the Tavily API. `tavily.plugin.spec.ts` replaces the SDK with a double, so only this suite sees an
 * SDK update that changes the request or the answer. The SDK sends through axios to a fixed address,
 * so the only changes made here are the base address it is built with and a proxy on a closed local
 * port for https, the scheme only the real API uses; everything else is the installed SDK.
 */
import { startLocalApi, type LocalApi, type LocalApiReply } from '@ever-works/plugin/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TavilySearchPlugin } from '../tavily.plugin.js';

const localTavily = vi.hoisted(() => ({ url: '', closedPort: '' }));

vi.mock('@tavily/core', async (importOriginal) => {
	const installed = await importOriginal<typeof import('@tavily/core')>();
	return {
		...installed,
		tavily: (options: Parameters<typeof installed.tavily>[0] = {}) =>
			installed.tavily({ ...options, apiBaseURL: localTavily.url, proxies: { https: localTavily.closedPort } })
	};
});

const SETTINGS = { apiKey: 'tvly-test-key' };

describe('TavilySearchPlugin through the installed Tavily SDK', () => {
	let api: LocalApi;

	beforeAll(async () => {
		const closed = await startLocalApi(() => ({}));
		await closed.close();
		localTavily.closedPort = closed.url;
	});

	afterEach(async () => {
		await api.close();
	});

	async function serve(answer: () => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		localTavily.url = api.url;
	}

	it('searches with the domains the plugin maps and reads the results', async () => {
		await serve(() => ({
			body: {
				query: 'seed trays',
				response_time: 0.4,
				images: [],
				results: [
					{
						title: 'Seed trays for spring',
						url: 'https://garden.example.com/trays',
						content: 'Twelve cells.',
						raw_content: 'Twelve cells, reusable.',
						score: 0.91,
						published_date: '2030-03-01'
					}
				]
			}
		}));

		const response = await new TavilySearchPlugin().search({
			query: 'seed trays',
			limit: 3,
			includeDomains: ['garden.example.com'],
			excludeDomains: ['ads.example.com'],
			settings: SETTINGS
		});

		expect(response.results).toEqual([
			{
				title: 'Seed trays for spring',
				url: 'https://garden.example.com/trays',
				snippet: 'Twelve cells.',
				position: 1,
				publishedDate: '2030-03-01',
				metadata: { score: 0.91, rawContent: 'Twelve cells, reusable.' }
			}
		]);
		const [request] = api.requests;
		expect(request).toMatchObject({
			method: 'POST',
			path: '/search',
			json: {
				query: 'seed trays',
				search_depth: 'advanced',
				max_results: 3,
				include_domains: ['garden.example.com'],
				exclude_domains: ['ads.example.com']
			}
		});
		expect(request.headers.authorization).toBe('Bearer tvly-test-key');
	});

	it('extracts the page text the API returns for a URL', async () => {
		await serve(() => ({
			body: {
				response_time: 0.7,
				results: [
					{
						url: 'https://garden.example.com/trays',
						title: 'Seed trays for spring',
						raw_content: 'Twelve cells, reusable.'
					}
				],
				failed_results: [],
				request_id: 'request-1'
			}
		}));

		const result = await new TavilySearchPlugin().extract({
			url: 'https://garden.example.com/trays',
			settings: SETTINGS
		});

		expect(result).toMatchObject({
			success: true,
			url: 'https://garden.example.com/trays',
			content: 'Twelve cells, reusable.',
			wordCount: 3
		});
		expect(api.requests[0]).toMatchObject({
			method: 'POST',
			path: '/extract',
			json: { urls: ['https://garden.example.com/trays'] }
		});
	});

	it('reports the reason Tavily gives when it refuses the key', async () => {
		await serve(() => ({ status: 401, body: { detail: { error: 'Unauthorized: missing or invalid API key.' } } }));

		const result = await new TavilySearchPlugin().validateConnection(SETTINGS);

		expect(result.success).toBe(false);
		expect(result.message).toContain('Unauthorized: missing or invalid API key.');
		expect(api.requests).toHaveLength(1);
	});
});
