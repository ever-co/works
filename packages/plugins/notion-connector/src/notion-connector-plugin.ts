import { randomUUID } from 'node:crypto';
import { Client } from '@notionhq/client';
import type {
	IConnectorPlugin,
	IEventSourcePlugin,
	ConnectorMetadata,
	ConnectorCallOptions,
	ChannelSendInput,
	ChannelSendResult,
	ChannelTargetConfig,
	ChannelVerification,
	EventSourceFailedPart,
	EventSourcePartStart,
	EventSourcePullInput,
	EventSourcePullResult,
	EventSourceBackfillInput,
	EventSourceBackfillResult,
	PluginCategory,
	PluginContext,
	PluginSettings,
	JsonSchema
} from '@ever-works/plugin';
import {
	PLUGIN_CAPABILITIES,
	EventSourceNotConfiguredError,
	clampEventSourceBackfillDays,
	eventSourcePartStart
} from '@ever-works/plugin';
import type { IngestedEventEnvelope } from '@ever-works/contracts';

/**
 * Payload text cap for ingested envelopes. Envelope payloads are
 * size-capped platform-side (32 KB serialized); a page title never
 * needs more than this to be useful in Memory/Activities.
 */
export const NOTION_EVENT_TEXT_MAX_CHARS = 4000;

/** Items requested per Notion page of results. */
export const NOTION_PULL_PAGE_SIZE = 50;

/**
 * Historical backfill bound: at most this many result pages per phase
 * (per database, or for the workspace search sweep) during the opt-in
 * first-pull backfill, so activation never becomes an unbounded crawl.
 */
export const NOTION_BACKFILL_MAX_PAGES = 10;

/**
 * Clamp the opt-in backfill window to the supported 0–90 day range.
 *
 * Delegates to the shared capability helper so the bound is stated once
 * for the whole connector fabric; the local export stays because it is
 * part of this plugin's published surface.
 */
export function clampBackfillDays(value: unknown): number {
	return clampEventSourceBackfillDays(value);
}

function truncateText(text: string): string {
	return text.length > NOTION_EVENT_TEXT_MAX_CHARS ? text.slice(0, NOTION_EVENT_TEXT_MAX_CHARS) : text;
}

/** Parse the database filter list: comma/space separated ids → array. */
function resolveDatabaseIds(settings: PluginSettings | undefined): string[] {
	const raw = settings?.databaseIds;
	if (typeof raw === 'string' && raw.trim().length > 0) {
		return raw
			.split(/[\s,]+/)
			.map((d) => d.trim())
			.filter((d) => d.length > 0);
	}
	return [];
}

/** Extract a readable message from a `@notionhq/client` error. */
function notionErrorMessage(err: unknown): string {
	const e = err as { code?: string; message?: string };
	return e.message ?? e.code ?? 'unknown error';
}

/**
 * True when Notion refuses one database or data source itself (not shared
 * with the integration, or gone), so the others can still be read. Any other
 * failure (a refused token, a rate limit, an outage, a request Notion rejects)
 * fails the pull, which is tried again over the same window.
 */
function isUnreadableDatabaseError(err: unknown): boolean {
	const code = (err as { code?: string } | null)?.code;
	return code === 'object_not_found' || code === 'restricted_resource';
}

/** True when the error means the integration token cannot comment. */
function isCommentCapabilityError(err: unknown): boolean {
	const code = (err as { code?: string }).code;
	return code === 'restricted_resource' || code === 'insufficient_permissions' || code === 'unauthorized';
}

/**
 * Opaque pull cursor. `m` is the sweep mode (`search` workspace-wide,
 * `db` for the configured-databases sweep), `d` the current database
 * id in `db` mode, `ds` the data source of that database being read,
 * `n` Notion's own page cursor, `s` the effective
 * since-watermark the sweep was started with (later pages of the same
 * sweep keep the SAME window), `f` flags a first-pull backfill sweep
 * and `b` counts result pages used in the current phase (backfill
 * bound). `o` flags that `n` is a place in a database read newest
 * change first. Malformed input restarts the sweep — safe, the ingest
 * pipeline dedupes on `(source, sourceEventId)`.
 */
interface NotionPullCursor {
	m: 'search' | 'db';
	d?: string;
	ds?: string;
	n?: string;
	s: string;
	f?: 1;
	b?: number;
	o?: 1;
}

function parsePullCursor(cursor: string | undefined): NotionPullCursor | undefined {
	if (!cursor) return undefined;
	try {
		const parsed = JSON.parse(cursor) as NotionPullCursor;
		if (parsed && (parsed.m === 'search' || parsed.m === 'db') && typeof parsed.s === 'string') {
			return parsed;
		}
	} catch {
		// fall through — treat as no cursor
	}
	return undefined;
}

/** Minimal shape of a Notion page object we consume. */
interface NotionPageObject {
	object?: string;
	id?: string;
	url?: string;
	created_time?: string;
	last_edited_time?: string;
	parent?: { type?: string; database_id?: string; page_id?: string };
	properties?: Record<string, { type?: string; title?: Array<{ plain_text?: string }> }>;
}

interface NotionResultPage {
	results?: NotionPageObject[];
	has_more?: boolean;
	next_cursor?: string | null;
}

/** Minimal shape of a Notion database object we consume. */
interface NotionDatabaseObject {
	data_sources?: Array<{ id?: string }>;
}

/** The subset of the `@notionhq/client` surface this plugin calls. */
interface NotionClientLike {
	users: { me(args: Record<string, unknown>): Promise<{ id?: string; name?: string | null }> };
	search(args: Record<string, unknown>): Promise<NotionResultPage>;
	databases: { retrieve(args: { database_id: string }): Promise<NotionDatabaseObject> };
	dataSources: { query(args: Record<string, unknown>): Promise<NotionResultPage> };
	comments: { create(args: Record<string, unknown>): Promise<{ id?: string }> };
}

/**
 * Notion API 2025-09-03 (client 5.x) reads a database's pages through its
 * data sources, so a database is read source by source, in Notion's order.
 */
async function dataSourceIdsOf(client: NotionClientLike, databaseId: string): Promise<string[]> {
	const database = await client.databases.retrieve({ database_id: databaseId });
	const ids: string[] = [];
	for (const source of database.data_sources ?? []) {
		if (typeof source?.id === 'string' && source.id.length > 0) {
			ids.push(source.id);
		}
	}
	return ids;
}

function queryDataSource(
	client: NotionClientLike,
	dataSourceId: string,
	since: string,
	after: string | undefined,
	newestFirst: boolean
): Promise<NotionResultPage> {
	const direction = newestFirst ? 'descending' : 'ascending';
	return client.dataSources.query({
		data_source_id: dataSourceId,
		page_size: NOTION_PULL_PAGE_SIZE,
		...(after ? { start_cursor: after } : {}),
		filter: { timestamp: 'last_edited_time', last_edited_time: { on_or_after: since } },
		sorts: [{ timestamp: 'last_edited_time', direction }]
	});
}

/** Where a `db` sweep goes on inside a database: its data source, Notion's page cursor, the pages used. */
interface DatabaseResume {
	dataSourceId: string | undefined;
	after: string | undefined;
	pagesUsed: number;
	newestFirst: boolean;
}

/** The page Notion answered for one data source of a database. */
interface DatabaseRead {
	dataSourceIds: string[];
	sourceIndex: number;
	page: NotionResultPage;
	pagesUsed: number;
	newestFirst: boolean;
}

/** A configured database, or one of its data sources, this connection cannot read. */
interface SkippedDatabase {
	databaseId: string;
	dataSourceId?: string;
	reason: string;
	error: unknown;
	start: EventSourcePartStart;
}

/** One entry per database, also when Notion refuses several of its data sources. */
function failedPartsOf(skipped: SkippedDatabase[]): Pick<EventSourcePullResult, 'failedParts'> {
	const parts = new Map<string, EventSourceFailedPart>();
	for (const { databaseId, error, start } of skipped) {
		parts.set(databaseId, { part: databaseId, error, start });
	}
	if (parts.size === 0) return {};
	return { failedParts: [...parts.values()] };
}

function skippedLabel(skipped: SkippedDatabase): string {
	if (skipped.dataSourceId) {
		return `data source ${skipped.dataSourceId} of database ${skipped.databaseId}`;
	}
	return `database ${skipped.databaseId}`;
}

/**
 * True when a `db` sweep resumes after Notion already answered one of its
 * queries. The plugin hands back a `db` cursor only after a read, so a cursor
 * inside a database or past the first one follows a read; `backfill()` opens
 * its sweep on the first database with nothing read yet.
 */
function sweepAlreadyRead(cursor: NotionPullCursor | undefined, dbIndex: number): boolean {
	if (!cursor) {
		return false;
	}
	const insideDatabase = Boolean(cursor.n) || Boolean(cursor.ds);
	const pastFirstDatabase = dbIndex > 0;
	return insideDatabase || pastFirstDatabase;
}

/**
 * The pull fails when no configured database can be read, so the host keeps
 * its window and reads it again once a database is shared with the integration.
 */
function noReadableDatabaseError(skipped: SkippedDatabase[]): Error {
	const details = skipped.map((entry) => `${skippedLabel(entry)} (${entry.reason})`).join(', ');
	return new Error(
		`notion-connector: this connection cannot read any of the configured databases: ${details}. ` +
			'Share them with the integration in Notion.'
	);
}

/** The cursor that opens the next phase of a `db` sweep, with its page counter reset. */
function nextDbPhase(
	databaseId: string,
	dataSourceId: string | undefined,
	since: string,
	backfill: boolean
): NotionPullCursor {
	const next: NotionPullCursor = { m: 'db', d: databaseId, s: since, b: 0 };
	if (dataSourceId) {
		next.ds = dataSourceId;
	}
	if (backfill) {
		next.f = 1;
	}
	return next;
}

function resolveApiKey(config: ChannelTargetConfig, options: ConnectorCallOptions): string | undefined {
	const candidates = [config.apiKey, options.settings?.apiKey];
	for (const c of candidates) {
		if (typeof c === 'string' && c.length > 0) return c;
	}
	return undefined;
}

/**
 * Resolve the destination page id for an outbound comment. A per-send
 * `pageId` overrides the connection's `defaultPageId`; the resolved
 * plugin `settings` default is the final fallback.
 */
function resolvePageId(config: ChannelTargetConfig, options: ConnectorCallOptions): string {
	const candidates = [config.pageId, config.defaultPageId, options.settings?.defaultPageId];
	for (const c of candidates) {
		if (typeof c === 'string' && c.length > 0) return c;
	}
	throw new Error('notion-connector: a page id is required (targetConfig.pageId or defaultPageId)');
}

/** Best-effort page title from the `title`-typed property. */
export function extractPageTitle(page: NotionPageObject): string | undefined {
	const properties = page.properties ?? {};
	for (const prop of Object.values(properties)) {
		if (prop?.type === 'title' && Array.isArray(prop.title)) {
			const title = prop.title
				.map((t) => t?.plain_text ?? '')
				.join('')
				.trim();
			if (title.length > 0) return title;
		}
	}
	return undefined;
}

/**
 * Notion connector (Wave 8) — first-party native connector.
 *
 * Outbound: appends a comment to a Notion page via `comments.create`
 * on the official `@notionhq/client` (integration-token auth; the SDK
 * pins the API host, so there is no SSRF surface). Integrations
 * without comment capabilities fail with a clear, actionable error.
 *
 * Event source: `pullEvents` sweeps pages created/edited since the
 * watermark — per configured database (`dataSources.query` on each of its
 * data sources, server-side `last_edited_time` filter) or workspace-wide (`search`, sorted by
 * `last_edited_time` descending with client-side windowing, since the
 * search API cannot filter by time) — normalized into
 * `IngestedEventEnvelope`s (`notion.page`, page url as `sourceUrl`)
 * for the platform's event-ingest spine. The opt-in historical
 * backfill (`backfillDays`, default 0 = off, max 90) widens the FIRST
 * pull's window only, with a per-phase page bound. Re-delivery across
 * overlapping windows is fine — the ingest pipeline dedupes on
 * `(source, sourceEventId)`.
 */
export class NotionConnectorPlugin implements IConnectorPlugin, IEventSourcePlugin {
	readonly id = 'notion-connector';
	readonly name = 'Notion Connector';
	readonly version = '1.0.0';
	readonly category: PluginCategory = 'connector';
	readonly capabilities = [
		PLUGIN_CAPABILITIES.CONNECTOR,
		PLUGIN_CAPABILITIES.CONNECTOR_NOTION,
		PLUGIN_CAPABILITIES.EVENT_SOURCE
	] as const;

	readonly providerName = 'notion';

	readonly connector: ConnectorMetadata = {
		direction: 'outbound',
		transport: 'poll',
		flags: {
			outboundMessage: true,
			outboundRecord: false,
			inbound: false,
			reply: false,
			pairing: false,
			richOutbound: false
		}
	};

	readonly settingsSchema: JsonSchema = {
		type: 'object',
		required: ['apiKey'],
		properties: {
			apiKey: {
				type: 'string',
				title: 'Notion integration token (ntn_… / secret_…)',
				'x-secret': true,
				'x-envVar': 'NOTION_API_KEY'
			},
			databaseIds: {
				type: 'string',
				title: 'Database ids to ingest pages from (comma-separated; workspace-wide search when empty)'
			},
			backfillDays: {
				type: 'number',
				title: 'Historical backfill window in days on first pull (0 = off, max 90)',
				description: `The first read brings at most the ${NOTION_PULL_PAGE_SIZE * NOTION_BACKFILL_MAX_PAGES} pages that changed last, of each database when databases are set. "Bring in older items" gets the rest.`,
				default: 0,
				minimum: 0,
				maximum: 90
			},
			defaultPageId: {
				type: 'string',
				title: 'Default page id for outbound comments'
			}
		}
	};

	private readonly idempotencyCache = new Map<string, ChannelSendResult>();

	private logger: PluginContext['logger'] | undefined;

	async onLoad(context: PluginContext): Promise<void> {
		// No warm-up resources; a Client is created per call.
		this.logger = context?.logger;
	}

	async onUnload(): Promise<void> {
		this.idempotencyCache.clear();
	}

	/** Testable seam — specs stub this; production uses the real SDK. */
	protected createClient(apiKey: string): NotionClientLike {
		return new Client({ auth: apiKey }) as unknown as NotionClientLike;
	}

	async verifyConnection(config: ChannelTargetConfig, options: ConnectorCallOptions): Promise<ChannelVerification> {
		const apiKey = resolveApiKey(config, options);
		if (!apiKey) {
			return { valid: false, message: 'apiKey is required' };
		}
		try {
			const me = await this.createClient(apiKey).users.me({});
			return {
				valid: true,
				details: {
					botId: me?.id,
					...(me?.name ? { botName: me.name } : {})
				}
			};
		} catch (err) {
			return { valid: false, message: `Notion users.me failed: ${notionErrorMessage(err)}` };
		}
	}

	/** Outbound leg — append a comment to a Notion page. */
	async send(payload: ChannelSendInput, options: ConnectorCallOptions): Promise<ChannelSendResult> {
		const config = payload.target ?? options.target ?? {};
		const apiKey = resolveApiKey(config, options);
		if (!apiKey) {
			throw new Error('notion-connector: an API key is required (targetConfig.apiKey or settings.apiKey)');
		}
		const pageId = resolvePageId(config, options);

		// Idempotency: scope the key to connectorId + page + messageRef with a
		// NUL separator so components can't collide across tenants (mirrors the
		// slack-connector hardening — this plugin is a module-level singleton).
		const cacheKey = `${options.connectorId ?? ''}\0${pageId}\0${payload.messageRef}`;
		const cached = this.idempotencyCache.get(cacheKey);
		if (cached) return cached;

		let commentId: string | undefined;
		try {
			const res = await this.createClient(apiKey).comments.create({
				parent: { page_id: pageId },
				rich_text: [{ type: 'text', text: { content: payload.text } }]
			});
			commentId = typeof res?.id === 'string' ? res.id : undefined;
		} catch (err) {
			if (isCommentCapabilityError(err)) {
				// The comments endpoint is capability-gated per integration —
				// surface exactly what to fix instead of a generic failure.
				throw new Error(
					'notion-connector: the integration token cannot comment on this page — grant the ' +
						`integration "Insert comments" capabilities and share the page with it (${notionErrorMessage(err)})`
				);
			}
			throw new Error(`Notion comments.create failed: ${notionErrorMessage(err)}`);
		}

		const result: ChannelSendResult = {
			provider: this.id,
			providerMessageId: commentId ?? `notion-${payload.messageRef}`,
			deliveredAt: new Date()
		};
		this.idempotencyCache.set(cacheKey, result);
		if (this.idempotencyCache.size > 500) {
			const firstKey = this.idempotencyCache.keys().next().value;
			if (firstKey) this.idempotencyCache.delete(firstKey);
		}
		return result;
	}

	// ── Event source (pull) ─────────────────────────────────────────────

	/**
	 * Pull one result page of the current sweep, normalized to
	 * envelopes. With `databaseIds` configured the sweep visits each
	 * database in turn (server-side `last_edited_time` filter), leaving out
	 * the ones this connection cannot read as long as it reads at least one;
	 * otherwise a workspace `search` sorted by `last_edited_time`
	 * descending is windowed client-side and stops at the first result
	 * older than the watermark. No returned cursor means the sweep is
	 * done.
	 *
	 * First pull (epoch/absent watermark, no cursor): the window is
	 * `now - backfillDays` when the opt-in backfill is on, otherwise
	 * `now` — history stays untouched unless the user asked for it. It is
	 * read newest change first, also in a database.
	 */
	async pullEvents(input: EventSourcePullInput): Promise<EventSourcePullResult> {
		const apiKey = input.settings?.apiKey;
		if (typeof apiKey !== 'string' || apiKey.length === 0) {
			throw new EventSourceNotConfiguredError('notion-connector: settings.apiKey is required to pull events');
		}

		const databaseIds = resolveDatabaseIds(input.settings);
		const cursor = parsePullCursor(input.cursor);
		let since: string;
		let backfill: boolean;
		let pagesUsed: number;
		let after: string | undefined;
		let mode: 'search' | 'db';

		if (cursor) {
			since = cursor.s;
			backfill = cursor.f === 1;
			pagesUsed = cursor.b ?? 0;
			after = cursor.n;
			mode = cursor.m;
		} else {
			const sinceMs = Date.parse(input.since);
			const firstPull = !Number.isFinite(sinceMs) || sinceMs <= 0;
			const backfillDays = clampBackfillDays(input.settings?.backfillDays);
			if (firstPull) {
				const start = backfillDays > 0 ? Date.now() - backfillDays * 86400_000 : Date.now();
				since = new Date(start).toISOString();
				backfill = backfillDays > 0;
			} else {
				since = new Date(sinceMs).toISOString();
				backfill = false;
			}
			pagesUsed = 0;
			after = undefined;
			mode = databaseIds.length > 0 ? 'db' : 'search';
		}

		const client = this.createClient(apiKey);
		const events: IngestedEventEnvelope[] = [];
		let hasMore = false;
		let nextNotionCursor: string | undefined;
		let stopSweep = false;

		if (mode === 'db') {
			return this.pullDatabases(client, databaseIds, cursor, { since, backfill, after, pagesUsed }, input);
		}

		// Workspace-wide search sweep. The search API cannot filter by
		// time, so we sort newest-first and stop at the first result that
		// falls behind the window.
		const page = await client.search({
			filter: { property: 'object', value: 'page' },
			sort: { direction: 'descending', timestamp: 'last_edited_time' },
			page_size: NOTION_PULL_PAGE_SIZE,
			...(after ? { start_cursor: after } : {})
		});
		for (const result of page.results ?? []) {
			const editedMs = Date.parse(result.last_edited_time ?? '');
			if (Number.isFinite(editedMs) && editedMs < Date.parse(since)) {
				stopSweep = true;
				break;
			}
			const envelope = this.normalizePage(result, since);
			if (envelope) events.push(envelope);
		}
		hasMore = page.has_more === true && typeof page.next_cursor === 'string';
		nextNotionCursor = typeof page.next_cursor === 'string' ? page.next_cursor : undefined;

		pagesUsed += 1;
		const budgetExhausted = backfill && pagesUsed >= NOTION_BACKFILL_MAX_PAGES;
		let next: NotionPullCursor | undefined;
		if (!stopSweep && hasMore && nextNotionCursor && !budgetExhausted) {
			next = {
				m: 'search',
				n: nextNotionCursor,
				s: since,
				...(backfill ? { f: 1 as const } : {}),
				b: pagesUsed
			};
		}
		return next ? { events, nextCursor: JSON.stringify(next) } : { events };
	}

	/**
	 * Bounded HISTORICAL sweep from an explicit `since` — the
	 * capability's opt-in `backfill()` method.
	 *
	 * Before this method existed, history was reachable only as a side
	 * effect of the FIRST pull (`settings.backfillDays` widening the
	 * initial window), so a user who activated the connector without the
	 * setting could never go back and fetch it. `backfill()` runs the
	 * same sweep (configured databases, else workspace search)
	 * out-of-band on a caller-chosen window, as many times as wanted —
	 * re-delivery is free because the ingest pipeline dedupes on
	 * `(source, sourceEventId)`.
	 *
	 * `until` is accepted for contract symmetry but NOT applied: the
	 * Notion filter bounds only the near end
	 * (`last_edited_time on_or_after`). An over-wide window costs
	 * duplicate deliveries, which the pipeline drops — never wrong data.
	 *
	 * One call fetches ONE page and hands back a cursor. The caller decides how
	 * many pages it asks for, so the page bound of the first pull
	 * (`NOTION_BACKFILL_MAX_PAGES`) does not apply: it would end the sweep early
	 * and call it complete.
	 */
	async backfill(input: EventSourceBackfillInput): Promise<EventSourceBackfillResult> {
		const sinceMs = Date.parse(input.since);
		if (!Number.isFinite(sinceMs)) {
			throw new EventSourceNotConfiguredError(
				`notion-connector: backfill requires a valid ISO 8601 "since" (received ${JSON.stringify(input.since)})`
			);
		}

		// Resume the caller's cursor, or open the sweep the same way a
		// first pull does: configured databases when present, otherwise
		// the workspace search.
		const databaseIds = resolveDatabaseIds(input.settings);
		const cursor =
			input.cursor ??
			JSON.stringify({
				m: databaseIds.length > 0 ? 'db' : 'search',
				...(databaseIds[0] ? { d: databaseIds[0] } : {}),
				s: new Date(sinceMs).toISOString(),
				b: 0
			} satisfies NotionPullCursor);

		const page = await this.pullEvents({
			since: input.since,
			cursor,
			...(input.settings ? { settings: input.settings } : {})
		});

		return page.nextCursor ? page : { ...page, complete: true };
	}

	/**
	 * One result page of the configured-databases sweep. A database or data
	 * source Notion refuses is left out, with one log line, and the same call
	 * goes on with the next one. A sweep that reaches its end without reading
	 * any configured database fails instead, so its window is pulled again.
	 */
	private async pullDatabases(
		client: NotionClientLike,
		databaseIds: string[],
		cursor: NotionPullCursor | undefined,
		sweep: { since: string; backfill: boolean; after: string | undefined; pagesUsed: number },
		input: EventSourcePullInput
	): Promise<EventSourcePullResult> {
		// A database dropped from settings mid-sweep restarts at the first.
		let dbIndex = 0;
		if (cursor?.d) {
			dbIndex = databaseIds.indexOf(cursor.d);
		}
		const alreadyRead = sweepAlreadyRead(cursor, dbIndex);
		if (dbIndex === -1) dbIndex = 0;
		if (!databaseIds[dbIndex]) {
			// Valid outbound-only configuration — nothing to pull.
			return { events: [] };
		}
		const skipped: SkippedDatabase[] = [];
		let resume: DatabaseResume = {
			dataSourceId: cursor?.ds,
			after: sweep.after,
			pagesUsed: sweep.pagesUsed,
			newestFirst: cursor?.o === 1
		};
		for (; dbIndex < databaseIds.length; dbIndex += 1) {
			const databaseId = databaseIds[dbIndex];
			const start = eventSourcePartStart(input, databaseId, { since: sweep.since, backfill: sweep.backfill });
			const read = await this.readDatabase(client, databaseId, resume, start, skipped);
			if (read) {
				this.warnSkipped(skipped);
				const page = this.databasePageResult(read, databaseId, databaseIds[dbIndex + 1], sweep, start);
				return { ...page, ...failedPartsOf(skipped) };
			}
			resume = { dataSourceId: undefined, after: undefined, pagesUsed: 0, newestFirst: false };
		}
		if (!alreadyRead) {
			throw noReadableDatabaseError(skipped);
		}
		this.warnSkipped(skipped);
		return { events: [], ...failedPartsOf(skipped) };
	}

	/**
	 * The first page Notion answers for a database, from the data source the
	 * sweep stopped at. A data source Notion refuses is left out and the next one
	 * is read; `undefined` when no data source of the database can be read.
	 */
	private async readDatabase(
		client: NotionClientLike,
		databaseId: string,
		resume: DatabaseResume,
		start: EventSourcePartStart,
		skipped: SkippedDatabase[]
	): Promise<DatabaseRead | undefined> {
		let dataSourceIds: string[];
		try {
			dataSourceIds = await dataSourceIdsOf(client, databaseId);
		} catch (err) {
			if (!isUnreadableDatabaseError(err)) throw err;
			skipped.push({ databaseId, reason: notionErrorMessage(err), error: err, start });
			return undefined;
		}
		if (dataSourceIds.length === 0) {
			const reason = 'no data source to read';
			skipped.push({ databaseId, reason, error: new Error(reason), start });
			return undefined;
		}
		let sourceIndex = -1;
		if (resume.dataSourceId) {
			sourceIndex = dataSourceIds.indexOf(resume.dataSourceId);
		}
		let after = resume.after;
		let pagesUsed = resume.pagesUsed;
		if (sourceIndex === -1) {
			// A sweep saved before data sources, or a source gone since, reads
			// this database again from its first source.
			sourceIndex = 0;
			after = undefined;
		}
		for (; sourceIndex < dataSourceIds.length; sourceIndex += 1) {
			const dataSourceId = dataSourceIds[sourceIndex];
			// Notion answers a page cursor only for the order it came from. From the start, the newest
			// change comes first when the page bound of a first pull may cut the end off.
			const newestFirst = after ? resume.newestFirst : start.backfill;
			try {
				const page = await queryDataSource(client, dataSourceId, start.since, after, newestFirst);
				return { dataSourceIds, sourceIndex, page, pagesUsed, newestFirst };
			} catch (err) {
				if (!isUnreadableDatabaseError(err)) throw err;
				skipped.push({ databaseId, dataSourceId, reason: notionErrorMessage(err), error: err, start });
			}
			after = undefined;
			pagesUsed = 0;
		}
		return undefined;
	}

	/** The events of a page read from a database, and the cursor of what the sweep reads next. */
	private databasePageResult(
		read: DatabaseRead,
		databaseId: string,
		nextDatabaseId: string | undefined,
		sweep: EventSourcePartStart,
		start: EventSourcePartStart
	): EventSourcePullResult {
		const { since, backfill } = sweep;
		const events: IngestedEventEnvelope[] = [];
		for (const result of read.page.results ?? []) {
			const envelope = this.normalizePage(result, start.since, databaseId);
			if (envelope) events.push(envelope);
		}
		const hasMore = read.page.has_more === true && typeof read.page.next_cursor === 'string';
		const nextNotionCursor = typeof read.page.next_cursor === 'string' ? read.page.next_cursor : undefined;

		const pagesUsed = read.pagesUsed + 1;
		const budgetExhausted = start.backfill && pagesUsed >= NOTION_BACKFILL_MAX_PAGES;
		const dataSourceId = read.dataSourceIds[read.sourceIndex];
		const nextDataSourceId = read.dataSourceIds[read.sourceIndex + 1];
		let next: NotionPullCursor | undefined;
		if (hasMore && nextNotionCursor && !budgetExhausted) {
			next = { m: 'db', d: databaseId, ds: dataSourceId, n: nextNotionCursor, s: since, b: pagesUsed };
			if (backfill) {
				next.f = 1;
			}
			if (read.newestFirst) {
				next.o = 1;
			}
		} else if (nextDataSourceId) {
			// Advance to the database's next data source (page counter resets per phase).
			next = nextDbPhase(databaseId, nextDataSourceId, since, backfill);
		} else if (nextDatabaseId) {
			// Advance to the next database (page counter resets per phase).
			next = nextDbPhase(nextDatabaseId, undefined, since, backfill);
		}
		return next ? { events, nextCursor: JSON.stringify(next) } : { events };
	}

	/** One log line per database or data source left out, once per sweep. */
	private warnSkipped(skipped: SkippedDatabase[]): void {
		for (const entry of skipped) {
			this.logger?.warn(
				`notion-connector: skipped ${skippedLabel(entry)}, this connection cannot read it (${entry.reason})`
			);
		}
	}

	private normalizePage(page: NotionPageObject, since: string, databaseId?: string): IngestedEventEnvelope | null {
		if (page.object !== 'page' || !page.id) return null;
		const lastEdited = page.last_edited_time ?? page.created_time;
		const editedMs = Date.parse(lastEdited ?? '');
		if (!Number.isFinite(editedMs)) return null;
		const occurredAt = new Date(editedMs).toISOString();
		const createdMs = Date.parse(page.created_time ?? '');
		const changeType = Number.isFinite(createdMs) && createdMs >= Date.parse(since) ? 'created' : 'edited';
		const title = extractPageTitle(page);
		const resolvedDatabaseId = databaseId ?? page.parent?.database_id;

		return {
			id: randomUUID(),
			source: this.id,
			sourceEventId: `${page.id}:${occurredAt}`,
			kind: 'notion.page',
			occurredAt,
			subject: {
				type: 'page',
				externalId: page.id,
				...(title ? { title } : {})
			},
			// Work routing: the owning database is the container. Pages
			// outside any database (workspace-root pages) carry no hint
			// and stay user-scoped.
			...(resolvedDatabaseId
				? {
						workHint: {
							kind: 'doc-database' as const,
							externalId: resolvedDatabaseId,
							...(title ? { label: title } : {})
						}
					}
				: {}),
			...(page.url ? { sourceUrl: page.url } : {}),
			payload: {
				pageId: page.id,
				...(title ? { title: truncateText(title) } : {}),
				changeType,
				...(page.created_time ? { createdTime: page.created_time } : {}),
				lastEditedTime: occurredAt,
				...(resolvedDatabaseId ? { databaseId: resolvedDatabaseId } : {})
			}
		};
	}
}

export const notionConnectorPlugin = new NotionConnectorPlugin();
