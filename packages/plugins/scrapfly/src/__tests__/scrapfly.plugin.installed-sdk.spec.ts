/**
 * The plugin through the installed `scrapfly-sdk`, against a local HTTP server that answers like the
 * Scrapfly API. `scrapfly.plugin.spec.ts` replaces the SDK with a double, so only this suite sees an
 * SDK update that changes the query the plugin's options turn into or the answer the plugin reads.
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ScrapflyPlugin } from '../scrapfly.plugin.js';

const SETTINGS = { apiKey: 'scp-test-key' };
const PAGE_URL = 'https://garden.example.com/trays';

function scrapeAnswer(result: Record<string, unknown>): LocalApiReply {
	return {
		body: {
			uuid: 'scrape-1',
			config: { url: PAGE_URL },
			context: {},
			result: {
				status: 'DONE',
				success: true,
				status_code: 200,
				format: 'text',
				response_headers: { 'content-type': 'text/markdown' },
				request_headers: {},
				log_url: 'https://scrapfly.example.com/logs/scrape-1',
				...result
			}
		}
	};
}

describe('ScrapflyPlugin through the installed Scrapfly SDK', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		restoreFetch = refuseOutsideHosts({ redirect: { 'api.scrapfly.io': api.url } }).restore;
	}

	it('extracts a page as markdown with the options the plugin maps', async () => {
		await serve(() => scrapeAnswer({ content: '# Seed trays\n\nTwelve cells, reusable.' }));

		const result = await new ScrapflyPlugin().extract({ url: PAGE_URL, settings: SETTINGS });

		expect(result).toMatchObject({
			success: true,
			content: '# Seed trays\n\nTwelve cells, reusable.',
			wordCount: 6
		});
		const [request] = api.requests;
		expect(request.method).toBe('GET');
		expect(request.path).toBe('/scrape');
		expect(Object.fromEntries(request.query)).toMatchObject({
			key: 'scp-test-key',
			url: PAGE_URL,
			format: 'markdown',
			asp: 'true',
			render_js: 'true',
			country: 'us'
		});
	});

	it('asks for a full-page screenshot and returns its address', async () => {
		await serve(() =>
			scrapeAnswer({
				content: '<html></html>',
				screenshots: {
					main: {
						url: 'https://scrapfly.example.com/screenshots/main.png',
						size: 4096,
						extension: 'png',
						format: 'fullpage',
						css_selector: null
					}
				}
			})
		);

		const result = await new ScrapflyPlugin().capture({ url: PAGE_URL, settings: SETTINGS });

		expect(result).toMatchObject({
			success: true,
			imageUrl: 'https://scrapfly.example.com/screenshots/main.png',
			fileSize: 4096
		});
		expect(api.requests[0].query.get('screenshots[main]')).toBe('fullpage');
	});

	it('reports the reason Scrapfly gives when it refuses the key', async () => {
		await serve(() => ({
			status: 401,
			body: { error_id: 'error-1', http_code: 401, message: 'Invalid API key', code: 'ERR::AUTH::INVALID_KEY' }
		}));

		const result = await new ScrapflyPlugin().extract({ url: PAGE_URL, settings: SETTINGS });

		expect(result.success).toBe(false);
		expect(result.error).toContain('Invalid API key');
		expect(api.requests).toHaveLength(1);
	});

	it('reports a refused key when checking the connection', async () => {
		await serve(() => ({ status: 401, body: { message: 'Invalid API key' } }));

		const result = await new ScrapflyPlugin().validateConnection(SETTINGS);

		expect(result.success).toBe(false);
		expect(result.message).toContain('401');
		expect(api.requests[0]).toMatchObject({ method: 'GET', path: '/account' });
		expect(api.requests[0].query.get('key')).toBe('scp-test-key');
	});
});
