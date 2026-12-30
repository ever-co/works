/**
 * The connector through the installed `masto` client, against a local HTTP server that answers like
 * a Mastodon instance. `mastodon-connector-plugin.spec.ts` replaces the client with a double, so only
 * this suite sees a client update that changes the request or how an answer's snake_case fields
 * become the camelCase ones the connector reads (`createdAt` decides where a pull stops).
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { MASTODON_PULL_PAGE_SIZE, MastodonConnectorPlugin } from './mastodon-connector-plugin.js';

const INSTANCE_URL = 'https://social.example.com';
const SETTINGS = { instanceUrl: INSTANCE_URL, accessToken: 'mast-test-token' };
const SINCE = '2030-07-20T00:00:00.000Z';

const GARDEN_ACCOUNT = {
	id: 'a-1',
	username: 'garden',
	acct: 'garden',
	display_name: 'Garden Club',
	url: `${INSTANCE_URL}/@garden`
};

describe('MastodonConnectorPlugin through the installed masto client', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		restoreFetch = refuseOutsideHosts({ redirect: { 'social.example.com': api.url } }).restore;
	}

	it('reads the account the token belongs to', async () => {
		await serve(() => ({ body: GARDEN_ACCOUNT }));

		const result = await new MastodonConnectorPlugin().verifyConnection({}, { settings: SETTINGS });

		expect(result).toEqual({
			valid: true,
			details: { instanceUrl: INSTANCE_URL, accountId: 'a-1', acct: 'garden', displayName: 'Garden Club' }
		});
		const [request] = api.requests;
		expect(request).toMatchObject({ method: 'GET', path: '/api/v1/accounts/verify_credentials' });
		expect(request.headers.authorization).toBe('Bearer mast-test-token');
	});

	it('posts a reply with the visibility and the status it answers', async () => {
		await serve(() => ({ body: { id: 'status-9', visibility: 'unlisted', content: '<p>Thanks!</p>' } }));

		const result = await new MastodonConnectorPlugin().send(
			{
				text: 'Thanks!',
				messageRef: 'ref-1',
				attribution: { userId: 'user-1' },
				target: { inReplyToId: 'status-1' }
			},
			{ connectorId: 'connector-1', settings: { ...SETTINGS, defaultVisibility: 'unlisted' } }
		);

		expect(result.providerMessageId).toBe('status-9');
		expect(api.requests[0]).toMatchObject({
			method: 'POST',
			path: '/api/v1/statuses',
			json: { status: 'Thanks!', visibility: 'unlisted', in_reply_to_id: 'status-1' }
		});
	});

	it('reads notifications newer than the window and stops at the first older one', async () => {
		await serve(() => ({
			body: [
				{
					id: 'n-new',
					type: 'mention',
					created_at: '2030-07-22T10:00:00.000Z',
					account: { id: 'a-2', acct: 'fan', display_name: 'Fan', url: `${INSTANCE_URL}/@fan` },
					status: { id: 's-1', content: '<p>Lovely trays</p>', url: `${INSTANCE_URL}/@fan/1` }
				},
				{ id: 'n-old', type: 'favourite', created_at: '2030-07-01T10:00:00.000Z' }
			]
		}));

		const result = await new MastodonConnectorPlugin().pullEvents({ since: SINCE, settings: SETTINGS });

		expect(result.events).toHaveLength(1);
		expect(result.events[0]).toMatchObject({
			sourceEventId: 'notification:n-new',
			occurredAt: '2030-07-22T10:00:00.000Z',
			actor: { name: 'Fan', externalId: 'a-2' },
			sourceUrl: `${INSTANCE_URL}/@fan/1`
		});
		expect(JSON.parse(result.nextCursor as string).p).toBe('statuses');
		const [request] = api.requests;
		expect(request.path).toBe('/api/v1/notifications');
		expect(request.query.get('limit')).toBe(String(MASTODON_PULL_PAGE_SIZE));
	});

	it('asks for the next page of statuses below the last one seen', async () => {
		await serve((request) => {
			if (request.path === '/api/v1/accounts/verify_credentials') {
				return { body: GARDEN_ACCOUNT };
			}
			return { body: [] };
		});
		const cursor = JSON.stringify({ p: 'statuses', n: 'status-80', s: SINCE, b: 1 });

		await new MastodonConnectorPlugin().pullEvents({ since: SINCE, cursor, settings: SETTINGS });

		const statusesRequest = api.requests[1];
		expect(statusesRequest.path).toBe('/api/v1/accounts/a-1/statuses');
		expect(statusesRequest.query.get('max_id')).toBe('status-80');
	});

	it('reports the reason the instance gives when it refuses the token', async () => {
		await serve(() => ({ status: 401, body: { error: 'The access token is invalid' } }));

		const result = await new MastodonConnectorPlugin().verifyConnection({}, { settings: SETTINGS });

		expect(result.valid).toBe(false);
		expect(result.message).toContain('The access token is invalid');
	});
});
