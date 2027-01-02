/**
 * The plugin through the installed `@qdrant/js-client-rest`, against a local HTTP server that
 * answers like Qdrant. The in-memory fake of `qdrant.plugin.spec.ts` follows the plugin's own
 * client port, so only this suite sees a method the client renamed or dropped.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QdrantPlugin } from './qdrant.plugin.js';

type SeenRequest = { method: string; path: string; body: unknown };

const CHUNK_ID = '6f1c2a52-3c1e-4c8e-9a57-1a7f3b0f2d11';
const COLLECTION = '/collections/test-kb-w1';

const STORED_PAYLOAD = {
	workId: 'w1',
	documentId: 'd1',
	chunkIndex: 0,
	content: 'Agents that write code',
	tokenCount: 4
};

function qdrantResult(result: unknown): unknown {
	return { result, status: 'ok', time: 0 };
}

function answerFor(request: SeenRequest): unknown {
	if (request.path === '/') {
		return { title: 'qdrant', version: '1.20.0' };
	}
	if (request.path === '/collections') {
		return qdrantResult({ collections: [] });
	}
	if (request.path.endsWith('/points/query')) {
		const point = { id: CHUNK_ID, version: 1, score: 0.8, payload: STORED_PAYLOAD };
		return qdrantResult({ points: [point] });
	}
	if (request.path.includes('/points')) {
		return qdrantResult({ operation_id: 1, status: 'completed' });
	}
	return qdrantResult(true);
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

describe('QdrantPlugin through the installed Qdrant client', () => {
	let server: Server;
	let seen: SeenRequest[];
	let plugin: QdrantPlugin;

	async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
		const [path] = (request.url ?? '/').split('?');
		const seenRequest = { method: request.method ?? '', path, body: await readBody(request) };
		seen.push(seenRequest);
		response.writeHead(200, { 'content-type': 'application/json' });
		response.end(JSON.stringify(answerFor(seenRequest)));
	}

	function callsToCollections(): string[] {
		return seen.filter((request) => request.path !== '/').map((request) => `${request.method} ${request.path}`);
	}

	beforeEach(async () => {
		seen = [];
		server = createServer((request, response) => {
			void answer(request, response);
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		plugin = new QdrantPlugin({
			settings: {
				qdrantUrl: `http://127.0.0.1:${port}`,
				collectionPrefix: 'test-kb',
				vectorSize: 3,
				distance: 'cosine'
			}
		});
	});

	afterEach(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('finds the chunks of a Work', async () => {
		const result = await plugin.queryChunks({ workId: 'w1', queryEmbedding: [1, 0, 0], topK: 3 });

		expect(result.hits.map((hit) => hit.chunk.id)).toEqual([CHUNK_ID]);
		expect(result.hits[0].chunk.content).toBe('Agents that write code');
		expect(result.hits[0].normalizedScore).toBeCloseTo(0.9);
		const queries = seen.filter((request) => request.path === `${COLLECTION}/points/query`);
		expect(queries).toHaveLength(1);
		expect(queries[0].body).toMatchObject({ query: [1, 0, 0], limit: 3, with_payload: true });
	});

	it('creates the collection, writes a document and deletes it', async () => {
		await plugin.upsertChunks({
			workId: 'w1',
			documentId: 'd1',
			chunks: [
				{
					id: CHUNK_ID,
					...STORED_PAYLOAD,
					embedding: [1, 0, 0],
					metadata: null,
					tenantId: null,
					organizationId: null
				}
			]
		});
		await plugin.deleteByDocument({ workId: 'w1', documentId: 'd1' });
		await plugin.deleteByWork({ workId: 'w1' });

		expect(callsToCollections()).toEqual([
			'GET /collections',
			`PUT ${COLLECTION}`,
			`POST ${COLLECTION}/points/delete`,
			`PUT ${COLLECTION}/points`,
			`POST ${COLLECTION}/points/delete`,
			`DELETE ${COLLECTION}`
		]);
	});
});
