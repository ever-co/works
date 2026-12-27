/**
 * The plugin through the installed `jira.js` client, against a local HTTP server that answers like
 * the Jira Cloud REST API. `jira-connector-plugin.spec.ts` replaces the client with a double, so only
 * this suite sees a client update that changes a request, an answer or how a refusal reaches the
 * plugin. The plugin only accepts a public https site, so the client is given one and the guard
 * sends that host to the local server.
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { JiraConnectorPlugin } from './jira-connector-plugin.js';

const SETTINGS = {
	baseUrl: 'https://garden-club.atlassian.net',
	email: 'rosa@example.com',
	apiToken: 'test-token'
};

const BASIC_AUTH = `Basic ${Buffer.from('rosa@example.com:test-token').toString('base64')}`;

const REFUSED: LocalApiReply = {
	status: 401,
	body: { errorMessages: ['Client must be authenticated to access this resource.'], errors: {} }
};

describe('JiraConnectorPlugin through the installed jira.js client', () => {
	let api: LocalApi;
	let outside: ReturnType<typeof refuseOutsideHosts>;

	afterEach(async () => {
		outside.restore();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		outside = refuseOutsideHosts({ redirect: { 'garden-club.atlassian.net': api.url } });
	}

	it('checks the connection as the account of the token', async () => {
		await serve(() => ({ body: { accountId: '5b10ac8d82e05b22cc7d4ef5', displayName: 'Rosa Diaz' } }));

		const verification = await new JiraConnectorPlugin().verifyConnection({}, { settings: SETTINGS });

		expect(verification).toMatchObject({
			valid: true,
			details: { site: SETTINGS.baseUrl, accountId: '5b10ac8d82e05b22cc7d4ef5', displayName: 'Rosa Diaz' }
		});
		expect(api.requests).toHaveLength(1);
		expect(api.requests[0]).toMatchObject({ method: 'GET', path: '/rest/api/3/myself' });
		expect(api.requests[0].headers.authorization).toBe(BASIC_AUTH);
		expect(outside.refused).toEqual([]);
	});

	it("says Jira's reason when it refuses the token", async () => {
		await serve(() => REFUSED);

		const verification = await new JiraConnectorPlugin().verifyConnection({}, { settings: SETTINGS });

		expect(verification.valid).toBe(false);
		expect(verification.message).toBe(
			'JIRA current-user lookup failed: Client must be authenticated to access this resource.'
		);
	});

	it('pulls a page of issues with their comments and keeps the next page token', async () => {
		await serve(() => ({
			body: {
				issues: [
					{
						id: '10001',
						key: 'ENG-42',
						fields: {
							summary: 'Order seed trays',
							created: '2026-07-21T10:00:00.000Z',
							updated: '2026-07-22T10:00:00.000Z',
							project: { key: 'ENG', name: 'Garden' },
							comment: {
								comments: [
									{
										id: '20001',
										body: {
											type: 'doc',
											version: 1,
											content: [
												{
													type: 'paragraph',
													content: [{ type: 'text', text: 'Twelve cells each.' }]
												}
											]
										},
										created: '2026-07-22T09:00:00.000Z',
										updated: '2026-07-22T09:00:00.000Z'
									}
								]
							}
						}
					}
				],
				nextPageToken: 'page-2'
			}
		}));

		const result = await new JiraConnectorPlugin().pullEvents({
			since: '2026-07-20T00:00:00.000Z',
			settings: SETTINGS
		});

		expect(result.events.map((event) => event.kind)).toEqual(['jira.issue', 'jira.comment']);
		expect(result.events[0]).toMatchObject({ sourceEventId: '10001:2026-07-22T10:00:00.000Z' });
		expect(result.nextCursor).toContain('page-2');
		const [search] = api.requests;
		expect(search).toMatchObject({ method: 'GET', path: '/rest/api/3/search/jql' });
		expect(search.query.get('jql')).toBe('updated >= "2026-07-20 00:00" ORDER BY updated ASC');
		expect(search.query.get('maxResults')).toBe('50');
		expect(search.query.get('fields')).toContain('comment');
	});

	it('posts the comment as a document and returns its id', async () => {
		await serve(() => ({ status: 201, body: { id: '10101' } }));

		const sent = await new JiraConnectorPlugin().send(
			{
				text: 'Seed swap moved to Sunday.',
				messageRef: 'ref-1',
				attribution: { userId: 'u1' },
				target: { issueKey: 'ENG-42' }
			},
			{ connectorId: 'conn-1', settings: SETTINGS }
		);

		expect(sent.providerMessageId).toBe('10101');
		const [posted] = api.requests;
		expect(posted).toMatchObject({ method: 'POST', path: '/rest/api/3/issue/ENG-42/comment' });
		expect(posted.json).toEqual({
			body: {
				type: 'doc',
				version: 1,
				content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Seed swap moved to Sunday.' }] }]
			}
		});
	});

	it("says Jira's reason when it refuses the comment", async () => {
		await serve(() => REFUSED);

		const sending = new JiraConnectorPlugin().send(
			{
				text: 'Seed swap moved to Sunday.',
				messageRef: 'ref-2',
				attribution: { userId: 'u1' },
				target: { issueKey: 'ENG-42' }
			},
			{ connectorId: 'conn-1', settings: SETTINGS }
		);

		await expect(sending).rejects.toThrow(
			'JIRA addComment failed: Client must be authenticated to access this resource.'
		);
	});
});
