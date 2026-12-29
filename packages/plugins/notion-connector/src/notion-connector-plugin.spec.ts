import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
	NotionConnectorPlugin,
	clampBackfillDays,
	extractPageTitle,
	NOTION_BACKFILL_MAX_PAGES,
	NOTION_PULL_PAGE_SIZE
} from './notion-connector-plugin.js';
import { supportsEventSourceBackfill } from '@ever-works/plugin';

const usersMeMock = vi.fn();
const searchMock = vi.fn();
const databasesRetrieveMock = vi.fn();
const dataSourcesQueryMock = vi.fn();
const commentsCreateMock = vi.fn();
const clientFactoryMock = vi.fn();

/** Subclass overriding the client seam so no real SDK call ever happens. */
class TestNotionConnectorPlugin extends NotionConnectorPlugin {
	protected override createClient(apiKey: string) {
		clientFactoryMock(apiKey);
		return {
			users: { me: usersMeMock },
			search: searchMock,
			databases: { retrieve: databasesRetrieveMock },
			dataSources: { query: dataSourcesQueryMock },
			comments: { create: commentsCreateMock }
		};
	}
}

const SETTINGS = { apiKey: 'ntn_secret_abc' };

function makePage(id: string, lastEdited: string, created = lastEdited, title = 'Doc') {
	return {
		object: 'page',
		id,
		url: `https://www.notion.so/${id}`,
		created_time: created,
		last_edited_time: lastEdited,
		properties: { Name: { type: 'title', title: [{ plain_text: title }] } }
	};
}

describe('NotionConnectorPlugin', () => {
	let plugin: TestNotionConnectorPlugin;

	beforeEach(() => {
		plugin = new TestNotionConnectorPlugin();
		usersMeMock.mockReset();
		searchMock.mockReset();
		databasesRetrieveMock.mockReset();
		databasesRetrieveMock.mockImplementation(async (args: { database_id: string }) => ({
			data_sources: [{ id: `${args.database_id}-source` }]
		}));
		dataSourcesQueryMock.mockReset();
		commentsCreateMock.mockReset();
		clientFactoryMock.mockReset();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('declares the connector + connector-notion + event-source capabilities and poll metadata', () => {
		expect(plugin.id).toBe('notion-connector');
		expect(plugin.category).toBe('connector');
		expect(plugin.capabilities).toContain('connector');
		expect(plugin.capabilities).toContain('connector-notion');
		expect(plugin.capabilities).toContain('event-source');
		expect(plugin.providerName).toBe('notion');
		expect(plugin.connector.direction).toBe('outbound');
		expect(plugin.connector.transport).toBe('poll');
		expect(plugin.connector.flags.outboundMessage).toBe(true);
		expect(plugin.connector.flags.inbound).toBe(false);
	});

	it('marks apiKey as x-secret and bounds backfillDays to 0–90 in the settings schema', () => {
		const props = plugin.settingsSchema.properties as Record<string, Record<string, unknown>>;
		expect(props.apiKey['x-secret']).toBe(true);
		expect(plugin.settingsSchema.required).toContain('apiKey');
		expect(props.backfillDays.default).toBe(0);
		expect(props.backfillDays.maximum).toBe(90);
		const limit = String(NOTION_PULL_PAGE_SIZE * NOTION_BACKFILL_MAX_PAGES);
		expect(props.backfillDays.description).toContain(`at most the ${limit} `);
		const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
		expect(manifest.everworks.plugin.settings.properties.backfillDays).toEqual(props.backfillDays);
		expect(clampBackfillDays(120)).toBe(90);
		expect(clampBackfillDays(-1)).toBe(0);
	});

	it('extractPageTitle reads the title-typed property and tolerates junk', () => {
		expect(extractPageTitle(makePage('p1', '2026-07-20T00:00:00.000Z', undefined as never, 'Hello'))).toBe('Hello');
		expect(extractPageTitle({ properties: {} })).toBeUndefined();
		expect(extractPageTitle({})).toBeUndefined();
	});

	describe('verifyConnection', () => {
		it('returns valid + bot details when users.me succeeds', async () => {
			usersMeMock.mockResolvedValueOnce({ id: 'bot-1', name: 'Works Bot' });
			const res = await plugin.verifyConnection({ apiKey: 'ntn_x' }, {});
			expect(res.valid).toBe(true);
			expect(res.details).toMatchObject({ botId: 'bot-1', botName: 'Works Bot' });
			expect(clientFactoryMock).toHaveBeenCalledWith('ntn_x');
		});

		it('returns invalid without calling the API when apiKey is missing', async () => {
			const res = await plugin.verifyConnection({}, {});
			expect(res.valid).toBe(false);
			expect(res.message).toMatch(/apiKey/);
			expect(usersMeMock).not.toHaveBeenCalled();
		});
	});

	describe('send', () => {
		const options = { connectorId: 'conn-1', settings: SETTINGS };

		it('appends a comment to the resolved page and returns its id', async () => {
			commentsCreateMock.mockResolvedValueOnce({ id: 'comment-3' });
			const res = await plugin.send(
				{
					text: 'note from the platform',
					messageRef: 'ref-1',
					attribution: { userId: 'u1' },
					target: { pageId: 'page-5' }
				},
				options
			);
			expect(commentsCreateMock).toHaveBeenCalledWith({
				parent: { page_id: 'page-5' },
				rich_text: [{ type: 'text', text: { content: 'note from the platform' } }]
			});
			expect(res.provider).toBe('notion-connector');
			expect(res.providerMessageId).toBe('comment-3');
		});

		it('is idempotent on messageRef — a retry never double-posts', async () => {
			commentsCreateMock.mockResolvedValue({ id: 'comment-1' });
			const payload = {
				text: 'once only',
				messageRef: 'ref-dup',
				attribution: { userId: 'u1' },
				target: { pageId: 'page-1' }
			};
			const first = await plugin.send(payload, options);
			const second = await plugin.send(payload, options);
			expect(commentsCreateMock).toHaveBeenCalledTimes(1);
			expect(second).toBe(first);
		});

		it('fails with a clear, actionable error when the token lacks comment capabilities', async () => {
			commentsCreateMock.mockRejectedValueOnce(
				Object.assign(new Error('Insufficient permissions for this endpoint.'), {
					code: 'restricted_resource'
				})
			);
			await expect(
				plugin.send(
					{ text: 'x', messageRef: 'r', attribution: { userId: 'u1' }, target: { pageId: 'page-1' } },
					options
				)
			).rejects.toThrow(/Insert comments/);
		});

		it('throws a clear error when no page id can be resolved', async () => {
			await expect(
				plugin.send({ text: 'x', messageRef: 'r', attribution: { userId: 'u1' } }, options)
			).rejects.toThrow(/page id is required/);
			expect(commentsCreateMock).not.toHaveBeenCalled();
		});
	});

	describe('pullEvents', () => {
		it('throws EventSourceNotConfiguredError when apiKey is missing', async () => {
			await expect(plugin.pullEvents({ since: new Date(0).toISOString(), settings: {} })).rejects.toMatchObject({
				name: 'EventSourceNotConfiguredError'
			});
			expect(searchMock).not.toHaveBeenCalled();
		});

		it('first pull with backfill off searches with a now-anchored window (no history)', async () => {
			vi.useFakeTimers();
			vi.setSystemTime(new Date('2026-07-25T12:00:00.000Z'));
			searchMock.mockResolvedValueOnce({
				results: [
					makePage('new-page', '2026-07-25T13:00:00.000Z'),
					makePage('old-page', '2026-07-01T00:00:00.000Z')
				],
				has_more: true,
				next_cursor: 'more'
			});
			const res = await plugin.pullEvents({ since: new Date(0).toISOString(), settings: SETTINGS });
			// Only the in-window page lands; the older result ends the sweep.
			expect(res.events).toHaveLength(1);
			expect(res.events[0].payload.pageId).toBe('new-page');
			expect(res.nextCursor).toBeUndefined();
		});

		it('first pull with backfillDays widens the window (clamped) and pages further back', async () => {
			vi.useFakeTimers();
			vi.setSystemTime(new Date('2026-07-25T12:00:00.000Z'));
			searchMock.mockResolvedValueOnce({
				results: [makePage('p1', '2026-07-10T00:00:00.000Z')],
				has_more: true,
				next_cursor: 'cursor-2'
			});
			const res = await plugin.pullEvents({
				since: new Date(0).toISOString(),
				settings: { ...SETTINGS, backfillDays: 30 }
			});
			expect(res.events).toHaveLength(1);
			const parsed = JSON.parse(res.nextCursor as string);
			expect(parsed).toMatchObject({ m: 'search', n: 'cursor-2', s: '2026-06-25T12:00:00.000Z', f: 1, b: 1 });
		});

		it('normalizes pages into notion.page envelopes with subject, sourceUrl and changeType', async () => {
			searchMock.mockResolvedValueOnce({
				results: [
					makePage('p-new', '2026-07-24T10:00:00.000Z', '2026-07-24T09:00:00.000Z', 'Fresh page'),
					makePage('p-edit', '2026-07-24T11:00:00.000Z', '2026-01-01T00:00:00.000Z', 'Old page')
				],
				has_more: false,
				next_cursor: null
			});
			const res = await plugin.pullEvents({ since: '2026-07-20T00:00:00.000Z', settings: SETTINGS });
			expect(res.events).toHaveLength(2);
			const fresh = res.events[0];
			expect(fresh.kind).toBe('notion.page');
			expect(fresh.sourceEventId).toBe('p-new:2026-07-24T10:00:00.000Z');
			expect(fresh.subject).toEqual({ type: 'page', externalId: 'p-new', title: 'Fresh page' });
			expect(fresh.sourceUrl).toBe('https://www.notion.so/p-new');
			expect(fresh.payload.changeType).toBe('created');
			expect(res.events[1].payload.changeType).toBe('edited');
			// The API key must never leak into the envelope.
			expect(JSON.stringify(res.events)).not.toContain(SETTINGS.apiKey);
		});

		it('queries configured databases with a server-side last_edited_time filter', async () => {
			dataSourcesQueryMock.mockResolvedValueOnce({
				results: [makePage('row-1', '2026-07-24T10:00:00.000Z')],
				has_more: false,
				next_cursor: null
			});
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});
			expect(searchMock).not.toHaveBeenCalled();
			const args = dataSourcesQueryMock.mock.calls[0][0];
			expect(args.data_source_id).toBe('db-a-source');
			expect(args.filter).toEqual({
				timestamp: 'last_edited_time',
				last_edited_time: { on_or_after: '2026-07-20T00:00:00.000Z' }
			});
			expect(res.events[0].payload.databaseId).toBe('db-a');
			// db-a exhausted → advance to db-b with a reset page counter.
			const parsed = JSON.parse(res.nextCursor as string);
			expect(parsed).toMatchObject({ m: 'db', d: 'db-b', s: '2026-07-20T00:00:00.000Z', b: 0 });
			expect(parsed.n).toBeUndefined();
		});

		it('pages a database via Notion cursors, keeping the SAME window across pages', async () => {
			dataSourcesQueryMock.mockResolvedValueOnce({
				results: [],
				has_more: true,
				next_cursor: 'db-page-2'
			});
			const first = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a' }
			});
			const parsed = JSON.parse(first.nextCursor as string);
			expect(parsed).toMatchObject({
				m: 'db',
				d: 'db-a',
				ds: 'db-a-source',
				n: 'db-page-2',
				s: '2026-07-20T00:00:00.000Z'
			});

			dataSourcesQueryMock.mockResolvedValueOnce({ results: [], has_more: false, next_cursor: null });
			const second = await plugin.pullEvents({
				since: '2026-07-24T00:00:00.000Z', // a moved watermark must NOT shift the running sweep
				cursor: first.nextCursor,
				settings: { ...SETTINGS, databaseIds: 'db-a' }
			});
			const args = dataSourcesQueryMock.mock.calls[1][0];
			expect(args.start_cursor).toBe('db-page-2');
			expect(args.filter.last_edited_time.on_or_after).toBe('2026-07-20T00:00:00.000Z');
			expect(second.nextCursor).toBeUndefined();
		});

		it('reads a database newest change first for the days before the connection only', async () => {
			dataSourcesQueryMock.mockResolvedValue({ results: [], has_more: true, next_cursor: 'page-2' });
			const settings = { ...SETTINGS, databaseIds: 'db-a', backfillDays: 30 };
			const epoch = new Date(0).toISOString();
			const begunBefore = JSON.stringify({
				m: 'db',
				d: 'db-a',
				ds: 'db-a-source',
				n: 'page-2',
				s: '2026-07-01T00:00:00.000Z',
				f: 1,
				b: 1
			});

			const first = await plugin.pullEvents({ since: epoch, settings });
			await plugin.pullEvents({ since: epoch, settings, cursor: first.nextCursor });
			await plugin.pullEvents({ since: epoch, settings, cursor: begunBefore });
			await plugin.pullEvents({ since: '2026-07-20T00:00:00.000Z', settings });

			const orders = dataSourcesQueryMock.mock.calls.map(([query]) => query.sorts[0].direction);
			expect(orders).toEqual(['descending', 'descending', 'ascending', 'ascending']);
		});

		it('bounds backfill sweeps to the per-phase page budget', async () => {
			dataSourcesQueryMock.mockResolvedValueOnce({
				results: [],
				has_more: true,
				next_cursor: 'even-more'
			});
			const res = await plugin.pullEvents({
				since: new Date(0).toISOString(),
				cursor: JSON.stringify({
					m: 'db',
					d: 'db-a',
					ds: 'db-a-source',
					n: 'page-n',
					s: '2026-05-01T00:00:00.000Z',
					f: 1,
					b: NOTION_BACKFILL_MAX_PAGES - 1
				}),
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b', backfillDays: 90 }
			});
			// Budget hit mid-database: advance to db-b instead of paging on.
			const parsed = JSON.parse(res.nextCursor as string);
			expect(parsed).toMatchObject({ m: 'db', d: 'db-b', b: 0 });
			expect(parsed.n).toBeUndefined();
		});

		it('reads every data source of a database before the next database', async () => {
			databasesRetrieveMock.mockResolvedValue({ data_sources: [{ id: 'orders' }, { id: 'returns' }] });
			dataSourcesQueryMock.mockResolvedValue({ results: [], has_more: false, next_cursor: null });
			const settings = { ...SETTINGS, databaseIds: 'db-a, db-b' };

			const first = await plugin.pullEvents({ since: '2026-07-20T00:00:00.000Z', settings });
			expect(databasesRetrieveMock.mock.calls[0][0]).toEqual({ database_id: 'db-a' });
			expect(dataSourcesQueryMock.mock.calls[0][0].data_source_id).toBe('orders');
			expect(JSON.parse(first.nextCursor as string)).toMatchObject({ m: 'db', d: 'db-a', ds: 'returns', b: 0 });

			const second = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				cursor: first.nextCursor,
				settings
			});
			expect(dataSourcesQueryMock.mock.calls[1][0].data_source_id).toBe('returns');
			const parsed = JSON.parse(second.nextCursor as string);
			expect(parsed).toMatchObject({ m: 'db', d: 'db-b', b: 0 });
			expect(parsed.ds).toBeUndefined();
		});

		it('reads a database again from its first source when the saved sweep names no data source', async () => {
			dataSourcesQueryMock.mockResolvedValueOnce({ results: [], has_more: false, next_cursor: null });
			await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				cursor: JSON.stringify({ m: 'db', d: 'db-a', n: 'database-page-2', s: '2026-07-20T00:00:00.000Z' }),
				settings: { ...SETTINGS, databaseIds: 'db-a' }
			});
			const args = dataSourcesQueryMock.mock.calls[0][0];
			expect(args.data_source_id).toBe('db-a-source');
			expect(args.start_cursor).toBeUndefined();
		});

		it('reads the next database in the same pull when a database has no data source to read', async () => {
			const warn = vi.fn();
			await plugin.onLoad({ logger: { log: vi.fn(), error: vi.fn(), warn, debug: vi.fn() } } as never);
			databasesRetrieveMock.mockResolvedValueOnce({ object: 'database', id: 'db-a' });
			dataSourcesQueryMock.mockResolvedValueOnce({
				results: [makePage('row-b', '2026-07-24T10:00:00.000Z')],
				has_more: false,
				next_cursor: null
			});
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});
			expect(dataSourcesQueryMock.mock.calls[0][0].data_source_id).toBe('db-b-source');
			expect(res.events.map((event) => event.payload.databaseId)).toEqual(['db-b']);
			expect(res.nextCursor).toBeUndefined();
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn).toHaveBeenCalledWith(
				'notion-connector: skipped database db-a, this connection cannot read it (no data source to read)'
			);
		});

		it('leaves out a database Notion refuses and reads the next one in the same pull', async () => {
			const warn = vi.fn();
			await plugin.onLoad({ logger: { log: vi.fn(), error: vi.fn(), warn, debug: vi.fn() } } as never);
			databasesRetrieveMock.mockRejectedValueOnce({
				code: 'object_not_found',
				message: 'Could not find database'
			});
			dataSourcesQueryMock.mockResolvedValueOnce({
				results: [makePage('row-b', '2026-07-24T10:00:00.000Z')],
				has_more: false,
				next_cursor: null
			});
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});
			expect(res.events.map((event) => event.subject.externalId)).toEqual(['row-b']);
			expect(res.nextCursor).toBeUndefined();
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn).toHaveBeenCalledWith(
				'notion-connector: skipped database db-a, this connection cannot read it (Could not find database)'
			);
		});

		it('names a skipped database once per sweep, not on every page of the next one', async () => {
			const warn = vi.fn();
			await plugin.onLoad({ logger: { log: vi.fn(), error: vi.fn(), warn, debug: vi.fn() } } as never);
			databasesRetrieveMock.mockRejectedValueOnce({ code: 'restricted_resource', message: 'No access' });
			dataSourcesQueryMock
				.mockResolvedValueOnce({ results: [], has_more: true, next_cursor: 'db-b-page-2' })
				.mockResolvedValueOnce({ results: [], has_more: false, next_cursor: null });
			const settings = { ...SETTINGS, databaseIds: 'db-a, db-b' };

			const first = await plugin.pullEvents({ since: '2026-07-20T00:00:00.000Z', settings });
			expect(JSON.parse(first.nextCursor as string)).toMatchObject({ d: 'db-b', n: 'db-b-page-2' });
			const second = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				cursor: first.nextCursor,
				settings
			});

			expect(second.nextCursor).toBeUndefined();
			expect(databasesRetrieveMock.mock.calls.map((call) => call[0].database_id)).toEqual([
				'db-a',
				'db-b',
				'db-b'
			]);
			expect(warn).toHaveBeenCalledTimes(1);
		});

		it('goes on with the next data source of a database when Notion refuses one', async () => {
			const warn = vi.fn();
			await plugin.onLoad({ logger: { log: vi.fn(), error: vi.fn(), warn, debug: vi.fn() } } as never);
			databasesRetrieveMock.mockResolvedValue({ data_sources: [{ id: 'orders' }, { id: 'returns' }] });
			dataSourcesQueryMock.mockRejectedValueOnce({ code: 'restricted_resource', message: 'No access' });
			dataSourcesQueryMock.mockResolvedValueOnce({
				results: [makePage('return-1', '2026-07-24T10:00:00.000Z')],
				has_more: false,
				next_cursor: null
			});
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});
			expect(dataSourcesQueryMock.mock.calls.map((call) => call[0].data_source_id)).toEqual([
				'orders',
				'returns'
			]);
			expect(res.events.map((event) => event.subject.externalId)).toEqual(['return-1']);
			expect(JSON.parse(res.nextCursor as string)).toMatchObject({ m: 'db', d: 'db-b', b: 0 });
			expect(warn).toHaveBeenCalledWith(
				'notion-connector: skipped data source orders of database db-a, this connection cannot read it (No access)'
			);
		});

		it('fails the pull when no configured database can be read, and reads the window once one is shared', async () => {
			const warn = vi.fn();
			await plugin.onLoad({ logger: { log: vi.fn(), error: vi.fn(), warn, debug: vi.fn() } } as never);
			const settings = { ...SETTINGS, databaseIds: 'db-a, db-b' };
			databasesRetrieveMock.mockRejectedValueOnce({
				code: 'object_not_found',
				message: 'Could not find database'
			});
			dataSourcesQueryMock.mockRejectedValueOnce({ code: 'restricted_resource', message: 'No access' });

			await expect(plugin.pullEvents({ since: '2026-07-20T00:00:00.000Z', settings })).rejects.toThrow(
				'notion-connector: this connection cannot read any of the configured databases: ' +
					'database db-a (Could not find database), data source db-b-source of database db-b (No access). ' +
					'Share them with the integration in Notion.'
			);
			expect(warn).not.toHaveBeenCalled();

			// The failed pull kept its window, so the next one asks for the same edits.
			dataSourcesQueryMock.mockResolvedValueOnce({
				results: [makePage('row-a', '2026-07-21T10:00:00.000Z')],
				has_more: false,
				next_cursor: null
			});
			const shared = await plugin.pullEvents({ since: '2026-07-20T00:00:00.000Z', settings });
			expect(shared.events.map((event) => event.subject.externalId)).toEqual(['row-a']);
			expect(dataSourcesQueryMock.mock.calls[1][0].filter.last_edited_time.on_or_after).toBe(
				'2026-07-20T00:00:00.000Z'
			);
		});

		it('fails a backfill that cannot read any configured database', async () => {
			databasesRetrieveMock.mockRejectedValue({ code: 'object_not_found', message: 'Could not find database' });
			await expect(
				plugin.backfill({ since: '2026-06-01T00:00:00.000Z', settings: { ...SETTINGS, databaseIds: 'db-a' } })
			).rejects.toThrow('cannot read any of the configured databases: database db-a (Could not find database)');
		});

		it('says which database it could not read, and from when it is still to be read', async () => {
			const notShared = { code: 'object_not_found', message: 'Could not find database' };
			databasesRetrieveMock.mockRejectedValueOnce(notShared);
			dataSourcesQueryMock.mockResolvedValueOnce({ results: [], has_more: false, next_cursor: null });
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});
			expect(res.failedParts).toEqual([
				{ part: 'db-a', start: { since: '2026-07-20T00:00:00.000Z', backfill: false }, error: notShared }
			]);
		});

		it('names a database once when several of its data sources cannot be read', async () => {
			databasesRetrieveMock.mockResolvedValueOnce({ data_sources: [{ id: 'ds-1' }, { id: 'ds-2' }] });
			dataSourcesQueryMock.mockRejectedValueOnce({ code: 'restricted_resource', message: 'no' });
			dataSourcesQueryMock.mockRejectedValueOnce({ code: 'restricted_resource', message: 'no' });
			dataSourcesQueryMock.mockResolvedValueOnce({ results: [], has_more: false, next_cursor: null });
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});
			expect(res.failedParts?.map(({ part }) => part)).toEqual(['db-a']);
		});

		it('reads a database it missed from where it stopped, and the others from the watermark', async () => {
			dataSourcesQueryMock.mockResolvedValue({ results: [], has_more: false, next_cursor: null });
			const missedParts = [{ part: 'db-b', start: { since: '2026-07-01T00:00:00.000Z', backfill: false } }];
			const settings = { ...SETTINGS, databaseIds: 'db-a, db-b' };
			const input = { since: '2026-07-20T00:00:00.000Z', settings, missedParts };
			const first = await plugin.pullEvents(input);
			await plugin.pullEvents({ ...input, cursor: first.nextCursor });
			const askedSince = dataSourcesQueryMock.mock.calls.map(
				([query]) => query.filter.last_edited_time.on_or_after
			);
			expect(askedSince).toEqual(['2026-07-20T00:00:00.000Z', '2026-07-01T00:00:00.000Z']);
		});

		it('leaves out the databases left at the end of a sweep that already read one', async () => {
			const warn = vi.fn();
			await plugin.onLoad({ logger: { log: vi.fn(), error: vi.fn(), warn, debug: vi.fn() } } as never);
			databasesRetrieveMock.mockRejectedValueOnce({
				code: 'object_not_found',
				message: 'Could not find database'
			});
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				cursor: JSON.stringify({ m: 'db', d: 'db-b', s: '2026-07-20T00:00:00.000Z', b: 0 }),
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});
			expect(res.events).toEqual([]);
			expect(res.nextCursor).toBeUndefined();
			expect(res.failedParts?.map(({ part }) => part)).toEqual(['db-b']);
			expect(warn).toHaveBeenCalledWith(
				'notion-connector: skipped database db-b, this connection cannot read it (Could not find database)'
			);
		});

		it('lets the pull fail, to be tried again, when Notion refuses the token or is unavailable', async () => {
			dataSourcesQueryMock.mockRejectedValueOnce({ code: 'rate_limited', message: 'Slow down' });
			await expect(
				plugin.pullEvents({
					since: '2026-07-20T00:00:00.000Z',
					settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
				})
			).rejects.toMatchObject({ code: 'rate_limited' });

			databasesRetrieveMock.mockRejectedValueOnce({ code: 'unauthorized', message: 'API token is invalid' });
			await expect(
				plugin.pullEvents({
					since: '2026-07-20T00:00:00.000Z',
					settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
				})
			).rejects.toMatchObject({ code: 'unauthorized' });
		});

		it('returns no events for a db sweep with no configured databases left', async () => {
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				cursor: JSON.stringify({ m: 'db', d: 'gone-db', s: '2026-07-20T00:00:00.000Z' }),
				settings: SETTINGS // databaseIds cleared since the sweep started
			});
			expect(res.events).toEqual([]);
			expect(res.nextCursor).toBeUndefined();
			expect(dataSourcesQueryMock).not.toHaveBeenCalled();
		});

		it('treats a malformed cursor as a fresh sweep instead of crashing', async () => {
			searchMock.mockResolvedValueOnce({ results: [], has_more: false, next_cursor: null });
			const res = await plugin.pullEvents({
				since: '2026-07-20T00:00:00.000Z',
				cursor: '}}}garbage',
				settings: SETTINGS
			});
			expect(searchMock).toHaveBeenCalledTimes(1);
			expect(res.events).toEqual([]);
		});
	});

	// `backfill()` capability method (audit item (l)).
	describe('backfill', () => {
		it('is exposed as the capability method, feature-detectable by callers', () => {
			expect(typeof plugin.backfill).toBe('function');
			expect(supportsEventSourceBackfill(plugin as never)).toBe(true);
		});

		it('⭐ sweeps an EXPLICIT window regardless of the settings backfillDays', async () => {
			searchMock.mockResolvedValue({ results: [], has_more: false, next_cursor: null });

			// `backfillDays` deliberately absent: history used to be
			// reachable ONLY through that first-pull setting.
			const result = await plugin.backfill({ since: '2026-05-01T00:00:00.000Z', settings: SETTINGS });

			expect(searchMock).toHaveBeenCalledTimes(1);
			expect(result.complete).toBe(true);
			expect(result.nextCursor).toBeUndefined();
		});

		it('opens on the configured databases when there are any, else workspace search', async () => {
			dataSourcesQueryMock.mockResolvedValue({ results: [], has_more: false, next_cursor: null });
			await plugin.backfill({
				since: '2026-05-01T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-1' }
			});
			expect(dataSourcesQueryMock.mock.calls[0][0].data_source_id).toBe('db-1-source');
			expect(searchMock).not.toHaveBeenCalled();
		});

		it('pages on past the bound of the first pull, and resumes from its cursor', async () => {
			searchMock.mockResolvedValue({ results: [], has_more: true, next_cursor: 'more' });

			const first = await plugin.backfill({ since: '2026-05-01T00:00:00.000Z', settings: SETTINGS });
			expect(first.complete).toBeUndefined();

			const position = JSON.parse(first.nextCursor as string);
			const later = await plugin.backfill({
				since: '2026-05-01T00:00:00.000Z',
				cursor: JSON.stringify({ ...position, b: NOTION_BACKFILL_MAX_PAGES }),
				settings: SETTINGS
			});
			expect(searchMock.mock.calls[1][0].start_cursor).toBe('more');
			expect(later.nextCursor).toBeDefined();
		});

		it('names a database it cannot read, although the rest is complete', async () => {
			const notShared = Object.assign(new Error('not shared'), { code: 'object_not_found', status: 404 });
			databasesRetrieveMock.mockRejectedValueOnce(notShared);
			dataSourcesQueryMock.mockResolvedValue({ results: [], has_more: false, next_cursor: null });

			const result = await plugin.backfill({
				since: '2026-05-01T00:00:00.000Z',
				settings: { ...SETTINGS, databaseIds: 'db-a, db-b' }
			});

			expect(result.complete).toBe(true);
			expect(result.failedParts?.map(({ part }) => part)).toEqual(['db-a']);
		});

		it('rejects a malformed window loudly instead of sweeping something arbitrary', async () => {
			await expect(plugin.backfill({ since: 'last week', settings: SETTINGS })).rejects.toThrow(/valid ISO 8601/);
		});

		it('still requires credentials — an unconfigured source fails with the stable error name', async () => {
			await expect(plugin.backfill({ since: '2026-05-01T00:00:00.000Z', settings: {} })).rejects.toMatchObject({
				name: 'EventSourceNotConfiguredError'
			});
		});
	});
});
