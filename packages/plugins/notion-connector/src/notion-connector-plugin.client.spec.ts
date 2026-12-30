/**
 * The plugin through the installed `@notionhq/client`, against a local HTTP server that answers
 * like Notion. The client double of `notion-connector-plugin.spec.ts` follows the plugin's own
 * client port, so only this suite sees a method the client renamed or dropped.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@notionhq/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotionConnectorPlugin } from './notion-connector-plugin.js';

type SeenRequest = { method: string; path: string; body: unknown };

const SINCE = '2030-01-01T00:00:00.000Z';

const PAGE = {
	object: 'page',
	id: 'page-1',
	url: 'https://notion.example.com/page-1',
	created_time: '2029-12-01T10:00:00.000Z',
	last_edited_time: '2030-01-02T10:00:00.000Z',
	parent: { type: 'data_source_id', data_source_id: 'ds-1', database_id: 'db-1' },
	properties: { Name: { type: 'title', title: [{ plain_text: 'Seed order' }] } }
};

const HIDDEN_DATABASE_ERROR = {
	object: 'error',
	status: 404,
	code: 'object_not_found',
	message:
		'Could not find database with ID: db-hidden. Make sure the relevant pages and databases are shared with your integration.'
};

function statusFor(request: SeenRequest): number {
	if (request.path === '/v1/databases/db-hidden') {
		return 404;
	}
	return 200;
}

function answerFor(request: SeenRequest): unknown {
	if (request.path === '/v1/databases/db-hidden') {
		return HIDDEN_DATABASE_ERROR;
	}
	if (request.path === '/v1/users/me') {
		return { object: 'user', id: 'bot-1', type: 'bot', name: 'Garden bot' };
	}
	if (request.path === '/v1/comments') {
		return { object: 'comment', id: 'comment-1' };
	}
	if (request.path === '/v1/databases/db-1') {
		return { object: 'database', id: 'db-1', data_sources: [{ id: 'ds-1', name: 'Orders' }] };
	}
	return { object: 'list', results: [PAGE], has_more: false, next_cursor: null };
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

describe('NotionConnectorPlugin through the installed Notion client', () => {
	let server: Server;
	let seen: SeenRequest[];
	let plugin: NotionConnectorPlugin;

	async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
		const [path] = (request.url ?? '/').split('?');
		const seenRequest = { method: request.method ?? '', path, body: await readBody(request) };
		seen.push(seenRequest);
		response.writeHead(statusFor(seenRequest), { 'content-type': 'application/json' });
		response.end(JSON.stringify(answerFor(seenRequest)));
	}

	function calls(): string[] {
		return seen.map((request) => `${request.method} ${request.path}`);
	}

	beforeEach(async () => {
		seen = [];
		server = createServer((request, response) => {
			void answer(request, response);
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		const baseUrl = `http://127.0.0.1:${port}`;
		class LocalNotionConnectorPlugin extends NotionConnectorPlugin {
			protected override createClient(apiKey: string) {
				return new Client({ auth: apiKey, baseUrl }) as unknown as ReturnType<
					NotionConnectorPlugin['createClient']
				>;
			}
		}
		plugin = new LocalNotionConnectorPlugin();
	});

	afterEach(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('reads a configured database through its data source', async () => {
		const result = await plugin.pullEvents({ since: SINCE, settings: { apiKey: 'test-key', databaseIds: 'db-1' } });

		expect(calls()).toEqual(['GET /v1/databases/db-1', 'POST /v1/data_sources/ds-1/query']);
		expect(seen[1].body).toMatchObject({
			page_size: 50,
			filter: { timestamp: 'last_edited_time', last_edited_time: { on_or_after: SINCE } },
			sorts: [{ timestamp: 'last_edited_time', direction: 'ascending' }]
		});
		expect(result.events.map((event) => event.subject.externalId)).toEqual(['page-1']);
		expect(result.events[0].payload.databaseId).toBe('db-1');
		expect(result.nextCursor).toBeUndefined();
	});

	it('leaves out a database Notion does not share with the connection and reads the next one', async () => {
		const result = await plugin.pullEvents({
			since: SINCE,
			settings: { apiKey: 'test-key', databaseIds: 'db-hidden, db-1' }
		});

		expect(calls()).toEqual([
			'GET /v1/databases/db-hidden',
			'GET /v1/databases/db-1',
			'POST /v1/data_sources/ds-1/query'
		]);
		expect(result.events.map((event) => event.subject.externalId)).toEqual(['page-1']);
	});

	it('fails the pull when Notion shares none of the configured databases with the connection', async () => {
		await expect(
			plugin.pullEvents({ since: SINCE, settings: { apiKey: 'test-key', databaseIds: 'db-hidden' } })
		).rejects.toThrow('cannot read any of the configured databases: database db-hidden (Could not find database');
	});

	it('verifies the token, comments on a page and searches the workspace', async () => {
		const verification = await plugin.verifyConnection({ apiKey: 'test-key' }, {});
		const sent = await plugin.send(
			{ text: 'Seedlings are up', messageRef: 'm1', target: { apiKey: 'test-key', pageId: 'page-1' } },
			{}
		);
		const pulled = await plugin.pullEvents({ since: SINCE, settings: { apiKey: 'test-key' } });

		expect(verification).toMatchObject({ valid: true, details: { botId: 'bot-1', botName: 'Garden bot' } });
		expect(sent.providerMessageId).toBe('comment-1');
		expect(pulled.events.map((event) => event.subject.externalId)).toEqual(['page-1']);
		expect(calls()).toEqual(['GET /v1/users/me', 'POST /v1/comments', 'POST /v1/search']);
	});
});
