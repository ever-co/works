/**
 * The plugin through the installed `@slack/webhook` SDK, against a local HTTP server that answers
 * like a Slack incoming webhook. `slack-channel-plugin.spec.ts` replaces the SDK with a double, so
 * only this suite sees an SDK update that changes the request or the answer (8.x moved from axios
 * to fetch and put the status on the error itself).
 */
import { refuseOutsideHosts, startLocalApi, type LocalApi } from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SlackChannelPlugin } from './slack-channel-plugin.js';

const WEBHOOK_URL = 'https://hooks.slack.com/services/T000/B000/garden';

const PAYLOAD = {
	text: 'Twenty trays are on their way.',
	messageRef: 'ref-17',
	attribution: { userId: 'user-1' },
	target: { webhookUrl: WEBHOOK_URL, username: 'Garden bot' }
};

describe('SlackChannelPlugin through the installed Slack webhook SDK', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(status: number, body: string): Promise<void> {
		api = await startLocalApi(() => ({ status, body, headers: { 'content-type': 'text/plain' } }));
		restoreFetch = refuseOutsideHosts({ redirect: { 'hooks.slack.com': api.url } }).restore;
	}

	it('posts the message to the webhook', async () => {
		await serve(200, 'ok');

		const result = await new SlackChannelPlugin().send(PAYLOAD, { channelId: 'channel-1' });

		expect(result.providerMessageId).toBe('slack-ref-17');
		const [request] = api.requests;
		expect(request.method).toBe('POST');
		expect(request.path).toBe('/services/T000/B000/garden');
		expect(request.json).toEqual({ text: 'Twenty trays are on their way.', username: 'Garden bot' });
	});

	it('reports the status Slack gives when it refuses the message', async () => {
		await serve(404, 'no_service');

		await expect(new SlackChannelPlugin().send(PAYLOAD, { channelId: 'channel-1' })).rejects.toThrow(
			'Slack webhook failed (404): An HTTP protocol error occurred: statusCode = 404'
		);
	});
});
