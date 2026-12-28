/**
 * The plugin through the installed `@slack/web-api` SDK, against a local HTTP server that answers
 * like the Slack Web API. `slack-connector-plugin.spec.ts` replaces the SDK with a double, so only
 * this suite sees an SDK update that changes the request or the answer (8.x moved from axios to
 * fetch).
 */
import { refuseOutsideHosts, startLocalApi, type LocalApi, type LocalApiReply } from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SlackConnectorPlugin } from './slack-connector-plugin.js';

const TARGET = { botToken: 'xoxb-test-token', channelId: 'C0GARDEN' };

describe('SlackConnectorPlugin through the installed Slack Web API SDK', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(reply: LocalApiReply): Promise<void> {
		api = await startLocalApi(() => reply);
		restoreFetch = refuseOutsideHosts({ redirect: { 'slack.com': api.url } }).restore;
	}

	it('posts the message to the channel and returns the ts Slack gives', async () => {
		await serve({ body: { ok: true, channel: 'C0GARDEN', ts: '1893456000.000100' } });

		const result = await new SlackConnectorPlugin().send(
			{
				text: 'Twenty trays are on their way.',
				messageRef: 'ref-17',
				attribution: { userId: 'user-1' },
				target: TARGET
			},
			{ connectorId: 'connector-1' }
		);

		expect(result.providerMessageId).toBe('1893456000.000100');
		const [request] = api.requests;
		expect(request.method).toBe('POST');
		expect(request.path).toBe('/api/chat.postMessage');
		expect(request.headers.authorization).toBe('Bearer xoxb-test-token');
		const form = new URLSearchParams(request.rawBody);
		expect(form.get('channel')).toBe('C0GARDEN');
		expect(form.get('text')).toBe('Twenty trays are on their way.');
	});

	it('checks the token and reports the team Slack names', async () => {
		await serve({
			body: {
				ok: true,
				team_id: 'T0GARDEN',
				team: 'Garden',
				user_id: 'U0BOT',
				url: 'https://garden.example.com/'
			}
		});

		const verification = await new SlackConnectorPlugin().verifyConnection({ botToken: 'xoxb-test-token' }, {});

		expect(api.requests[0].path).toBe('/api/auth.test');
		expect(verification).toEqual({
			valid: true,
			details: { teamId: 'T0GARDEN', team: 'Garden', botUserId: 'U0BOT', url: 'https://garden.example.com/' }
		});
	});

	it('reports the error Slack gives when it refuses the message', async () => {
		await serve({ body: { ok: false, error: 'channel_not_found' } });

		await expect(
			new SlackConnectorPlugin().send(
				{
					text: 'Twenty trays are on their way.',
					messageRef: 'ref-18',
					attribution: { userId: 'user-1' },
					target: TARGET
				},
				{ connectorId: 'connector-1' }
			)
		).rejects.toThrow('Slack chat.postMessage failed: channel_not_found');
	});

	describe('pullEvents', () => {
		const pull = () =>
			new SlackConnectorPlugin().pullEvents({
				since: '2026-12-17T08:00:00.000Z',
				settings: { botToken: 'xoxb-test-token', eventChannelIds: 'C0GARDEN' }
			});

		it('gives up after two more tries when Slack is down, the next tick asks again', async () => {
			await serve({ status: 503, body: 'down' });

			await expect(pull()).rejects.toThrow();

			expect(api.requests).toHaveLength(3);
		}, 20_000);

		it.each(['chat.getPermalink', 'auth.test'])(
			'reads the page again later when Slack fails in the middle of it, at %s',
			async (method) => {
				const mention = { type: 'message', user: 'U1', text: 'hi <@U0BOT>', ts: '1797000000.000100' };
				const answers: Record<string, unknown> = {
					'conversations.history': { ok: true, messages: [mention] },
					'chat.getPermalink': { ok: true, permalink: 'https://garden.example.com/p1' },
					'auth.test': { ok: true, user_id: 'U0BOT' }
				};
				let isInTrouble = true;
				api = await startLocalApi(({ path }) => {
					if (isInTrouble && path.includes(method)) return { status: 503, body: 'down' };
					const name = Object.keys(answers).find((candidate) => path.includes(candidate));
					return { body: answers[name ?? ''] };
				});
				restoreFetch = refuseOutsideHosts({ redirect: { 'slack.com': api.url } }).restore;

				await expect(pull()).rejects.toThrow();
				isInTrouble = false;

				const { events } = await pull();
				expect(events).toMatchObject([{ kind: 'slack.mention', sourceUrl: 'https://garden.example.com/p1' }]);
			},
			30_000
		);

		it('still waits as long as Slack asks for before it goes on', async () => {
			const replies: LocalApiReply[] = [
				{ status: 429, headers: { 'Retry-After': '2' }, body: {} },
				{ body: { ok: true, messages: [] } }
			];
			api = await startLocalApi(() => replies.shift() ?? { body: { ok: true, user_id: 'U0BOT' } });
			restoreFetch = refuseOutsideHosts({ redirect: { 'slack.com': api.url } }).restore;
			const startedAt = Date.now();

			await expect(pull()).resolves.toEqual({ events: [] });

			expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1_900);
		}, 20_000);

		it('says that Slack limits the app when waiting did not help', async () => {
			await serve({ status: 429, headers: { 'Retry-After': '1' }, body: {} });

			await expect(pull()).rejects.toMatchObject({ code: 'slack_webapi_rate_limited_error' });
		}, 20_000);
	});
});
