/**
 * `ComposioClient` through the installed `@composio/core`, against a local HTTP server that answers
 * like the Composio API. The SDK double of `composio-client.spec.ts` follows the client's own port,
 * so only this suite sees an SDK update that changes a call or an answer.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ComposioClient } from '../utils/composio-client.js';

type SeenRequest = { method: string; path: string; query: string; body: unknown };

const TOOLKIT = {
	slug: 'github',
	name: 'GitHub',
	meta: { logo: '', description: 'Code hosting', categories: [], tools_count: 1, triggers_count: 0 },
	is_local_toolkit: false,
	auth_schemes: [],
	composio_managed_auth_schemes: [],
	no_auth: false
};

const TOOL = {
	slug: 'GITHUB_GET_REPOS',
	name: 'Get repositories',
	description: 'Lists repositories',
	human_description: 'Lists repositories',
	input_parameters: { type: 'object', properties: { owner: { type: 'string' } } },
	output_parameters: { type: 'object', properties: {} },
	toolkit: { slug: 'github', name: 'GitHub', logo: '' },
	version: '20250909_00',
	available_versions: ['20250909_00'],
	tags: [],
	scopes: [],
	no_auth: false,
	is_deprecated: false,
	deprecated: {
		displayName: 'Get repositories',
		version: '20250909_00',
		available_versions: [],
		is_deprecated: false,
		toolkit: { logo: '' }
	}
};

const TOOL_REF = { toolkit: 'GITHUB', toolSlug: 'GITHUB_GET_REPOS', userId: 'user-1' };

function answerFor(request: SeenRequest): { status: number; body: unknown } {
	if (request.path.endsWith('/toolkits')) {
		return {
			status: 200,
			body: { items: [TOOLKIT], next_cursor: null, total_pages: 1, current_page: 1, total_items: 1 }
		};
	}
	if (request.path.includes('/tools/execute/')) {
		return {
			status: 200,
			body: { data: { repos: ['seed-orders'] }, error: null, successful: true, log_id: 'log_1' }
		};
	}
	if (request.path.includes('/tools/')) {
		return { status: 200, body: TOOL };
	}
	return { status: 404, body: { error: { message: 'no such route', code: 404 } } };
}

function readBody(request: IncomingMessage): Promise<unknown> {
	return new Promise((resolve) => {
		let text = '';
		request.on('data', (part: Buffer) => {
			text += part.toString('utf8');
		});
		request.on('end', () => {
			if (text.length === 0) {
				resolve(undefined);
				return;
			}
			resolve(JSON.parse(text));
		});
	});
}

/**
 * The SDK also checks npm for a newer version and reports usage. Any request to a host other than
 * this machine is refused, so the suite never reaches a real service.
 */
function refuseOutsideHosts(): () => void {
	const original = globalThis.fetch;
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(input instanceof Request ? input.url : input.toString());
		if (url.hostname !== '127.0.0.1') {
			throw new TypeError(`refused outside host ${url.origin}`);
		}
		return original(input, init);
	}) as typeof fetch;
	return () => {
		globalThis.fetch = original;
	};
}

describe('ComposioClient through the installed Composio SDK', () => {
	let server: Server;
	let baseUrl: string;
	let seen: SeenRequest[];
	let restoreFetch: () => void;

	function createClient(): ComposioClient {
		return new ComposioClient({ apiKey: 'test-key', baseUrl, logger: { log: () => {}, warn: () => {} } });
	}

	beforeEach(async () => {
		restoreFetch = refuseOutsideHosts();
		seen = [];
		server = createServer((request, response) => {
			void (async () => {
				const [path, query = ''] = (request.url ?? '/').split('?');
				const seenRequest = { method: request.method ?? '', path, query, body: await readBody(request) };
				seen.push(seenRequest);
				const reply = answerFor(seenRequest);
				response.writeHead(reply.status, { 'content-type': 'application/json' });
				response.end(JSON.stringify(reply.body));
			})();
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		baseUrl = `http://127.0.0.1:${port}`;
	});

	afterEach(async () => {
		restoreFetch();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('counts the toolkits the API key can see', async () => {
		const toolkits = await createClient().listToolkits(1);

		expect(toolkits.map((toolkit) => toolkit.slug)).toEqual(['github']);
		const listCall = seen.find((request) => request.path.endsWith('/toolkits'));
		expect(listCall?.query).toContain('limit=1');
	});

	describe('running a tool', () => {
		const pinVariable = 'COMPOSIO_TOOLKIT_VERSION_GITHUB';
		let pinBefore: string | undefined;

		beforeEach(() => {
			pinBefore = process.env[pinVariable];
			delete process.env[pinVariable];
		});

		afterEach(() => {
			if (pinBefore === undefined) {
				delete process.env[pinVariable];
				return;
			}
			process.env[pinVariable] = pinBefore;
		});

		function executeCall(): SeenRequest | undefined {
			return seen.find((request) => request.path.includes('/tools/execute/'));
		}

		it('runs a tool with no pinned toolkit version at its latest version', async () => {
			const result = await createClient().executeTool(TOOL_REF, { owner: 'garden' });

			expect(result.data).toEqual({ repos: ['seed-orders'] });
			expect(executeCall()?.body).toMatchObject({
				user_id: 'user-1',
				arguments: { owner: 'garden' },
				version: 'latest'
			});
		});

		it('sends the toolkit version pinned in the environment', async () => {
			process.env[pinVariable] = '20250909_00';

			await createClient().executeTool(TOOL_REF, { owner: 'garden' });

			expect(executeCall()?.body).toMatchObject({ version: '20250909_00' });
		});
	});
});
