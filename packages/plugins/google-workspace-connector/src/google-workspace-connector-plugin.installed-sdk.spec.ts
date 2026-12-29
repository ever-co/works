/**
 * The plugin through the installed `@googleapis/drive` and `@googleapis/calendar`, against a local
 * HTTP server that answers like Google. The client double of `google-workspace-connector-plugin.spec.ts`
 * follows the plugin's own port, so only this suite sees an SDK update that changes a call or an answer.
 * The installed OAuth2 client is kept; only the fetch its transport uses is pointed at the local server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLocalApi, type LocalApi, type LocalApiReply, type LocalApiRequest } from '@ever-works/plugin/testing';
import { GoogleWorkspaceConnectorPlugin } from './google-workspace-connector-plugin.js';

const local = vi.hoisted(() => ({ url: '', hosts: [] as string[] }));

vi.mock('@googleapis/drive', async (importOriginal) => {
	const installed = await importOriginal<typeof import('@googleapis/drive')>();
	type OAuth2Options = Exclude<ConstructorParameters<typeof installed.auth.OAuth2>[0], string>;
	const toLocalApi = (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
		const target = new URL(String(input));
		local.hosts.push(target.host);
		return fetch(`${local.url}${target.pathname}${target.search}`, init);
	};
	class LocalOAuth2 extends installed.auth.OAuth2 {
		constructor(options?: OAuth2Options) {
			super({ ...options, transporterOptions: { fetchImplementation: toLocalApi } });
		}
	}
	return { ...installed, auth: { ...installed.auth, OAuth2: LocalOAuth2 } };
});

const SETTINGS = {
	clientId: 'client-1.apps.googleusercontent.com',
	clientSecret: 'test-secret',
	refreshToken: 'test-refresh-token'
};

const SINCE = '2030-01-01T00:00:00.000Z';

const REPORT = {
	id: 'file-1',
	name: 'Seed order report',
	mimeType: 'application/pdf',
	createdTime: '2029-12-20T09:00:00.000Z',
	modifiedTime: '2030-01-02T10:00:00.000Z',
	webViewLink: 'https://drive.example.com/file-1',
	parents: ['folder-1'],
	lastModifyingUser: { displayName: 'Ada Example', permissionId: 'perm-1' }
};

const TRANSCRIPT = {
	id: 'doc-1',
	name: 'Weekly planting call - Transcript',
	mimeType: 'application/vnd.google-apps.document',
	createdTime: '2030-01-02T11:00:00.000Z',
	modifiedTime: '2030-01-02T11:30:00.000Z',
	webViewLink: 'https://drive.example.com/doc-1'
};

const EVENT = {
	id: 'event-1',
	summary: 'Greenhouse walk',
	created: '2029-12-28T08:00:00.000Z',
	updated: '2030-01-03T08:00:00.000Z',
	start: { dateTime: '2030-01-10T09:00:00.000Z' },
	end: { dateTime: '2030-01-10T10:00:00.000Z' },
	organizer: { email: 'ada@example.com' },
	htmlLink: 'https://calendar.example.com/event-1'
};

function tokenAnswer(request: LocalApiRequest): LocalApiReply {
	const form = new URLSearchParams(request.rawBody);
	if (form.get('refresh_token') !== SETTINGS.refreshToken) {
		return {
			status: 400,
			body: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }
		};
	}
	return { body: { access_token: 'access-1', expires_in: 3599, token_type: 'Bearer' } };
}

function answer(request: LocalApiRequest): LocalApiReply {
	if (request.path === '/token') {
		return tokenAnswer(request);
	}
	if (request.path === '/drive/v3/files') {
		return { body: { files: [REPORT, TRANSCRIPT] } };
	}
	if (request.path === '/drive/v3/files/doc-1/export') {
		return { body: 'Ada: the seedlings are up.', headers: { 'content-type': 'text/plain' } };
	}
	if (request.path === '/calendar/v3/calendars/primary/events') {
		return { body: { items: [EVENT] } };
	}
	return { status: 404, body: { error: { code: 404, message: 'Not found' } } };
}

describe('GoogleWorkspaceConnectorPlugin through the installed Google API clients', () => {
	let api: LocalApi;
	let plugin: GoogleWorkspaceConnectorPlugin;

	beforeEach(async () => {
		api = await startLocalApi(answer);
		local.url = api.url;
		local.hosts = [];
		plugin = new GoogleWorkspaceConnectorPlugin();
	});

	afterEach(async () => {
		await api.close();
	});

	function calls(): string[] {
		return api.requests.map((request) => `${request.method} ${request.path}`);
	}

	it('verifies the connection with a token refresh and a one-file Drive list', async () => {
		const verification = await plugin.verifyConnection({}, { settings: SETTINGS });

		expect(verification).toEqual({ valid: true, details: { clientId: SETTINGS.clientId } });
		expect(calls()).toEqual(['POST /token', 'GET /drive/v3/files']);
		expect(local.hosts).toEqual(['oauth2.googleapis.com', 'www.googleapis.com']);
		const form = new URLSearchParams(api.requests[0].rawBody);
		expect(form.get('grant_type')).toBe('refresh_token');
		expect(form.get('client_id')).toBe(SETTINGS.clientId);
		const list = api.requests[1];
		expect(list.headers.authorization).toBe('Bearer access-1');
		expect(list.query.get('q')).toBe('trashed = false');
		expect(list.query.get('pageSize')).toBe('1');
	});

	it('pulls Drive files, with the text of a Meet transcript, then calendar events', async () => {
		const drive = await plugin.pullEvents({ since: SINCE, settings: SETTINGS });
		const cursor = JSON.parse(drive.nextCursor as string);
		const calendar = await plugin.pullEvents({ since: SINCE, cursor: drive.nextCursor, settings: SETTINGS });

		expect(drive.events.map((event) => event.kind)).toEqual(['google.drive-change', 'google.meet-recording']);
		expect(JSON.stringify(drive.events[1].payload)).toContain('Ada: the seedlings are up.');
		expect(cursor).toMatchObject({ p: 'calendar' });
		expect(calendar.events.map((event) => event.subject?.externalId)).toEqual(['event-1']);
		const export_ = api.requests.find((request) => request.path === '/drive/v3/files/doc-1/export');
		expect(export_?.query.get('mimeType')).toBe('text/plain');
		const events = api.requests.find((request) => request.path === '/calendar/v3/calendars/primary/events');
		expect(events?.query.get('updatedMin')).toBe(SINCE);
		expect(events?.query.get('singleEvents')).toBe('true');
	});

	it('asks Drive for the newest change first for the days before the connection only', async () => {
		const settings = { ...SETTINGS, surfaces: 'drive', backfillDays: 30 };
		const epoch = new Date(0).toISOString();
		const place = { p: 'drive', n: 'page-2', s: SINCE, f: 1, b: 1 };

		await plugin.pullEvents({ since: epoch, settings });
		await plugin.pullEvents({ since: epoch, settings, cursor: JSON.stringify({ ...place, o: 1 }) });
		await plugin.pullEvents({ since: epoch, settings, cursor: JSON.stringify(place) });
		await plugin.pullEvents({ since: SINCE, settings });

		const lists = api.requests.filter((request) => request.path === '/drive/v3/files');
		expect(lists.map((request) => request.query.get('orderBy'))).toEqual([
			'modifiedTime desc',
			'modifiedTime desc',
			'modifiedTime',
			'modifiedTime'
		]);
	});

	it('reports the reason Google gives when it refuses the refresh token', async () => {
		const verification = await plugin.verifyConnection(
			{},
			{ settings: { ...SETTINGS, refreshToken: 'revoked-token' } }
		);

		expect(verification.valid).toBe(false);
		expect(verification.message).toContain('Google Drive lookup failed: invalid_grant');
		expect(calls()).toEqual(['POST /token']);
	});
});
