/**
 * The plugin through the installed `postmark` SDK, against a local HTTP server that answers like
 * Postmark. `postmark-plugin.spec.ts` replaces the SDK with a double, so only this suite sees an SDK
 * update that changes the request or the answer (5.x moved the client from axios to fetch).
 */
import { refuseOutsideHosts, startLocalApi, type LocalApi } from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { PostmarkPlugin } from './postmark-plugin.js';

const INPUT = {
	from: 'orders@example.com',
	fromName: 'Garden Orders',
	to: ['marie@example.com', 'paul@example.com'],
	subject: 'Your seed order',
	bodyText: 'Twenty trays are on their way.',
	replyTo: 'help@example.com',
	headers: { 'In-Reply-To': '<order-17@example.com>' },
	messageRef: 'ref-17'
};

const OPTIONS = { userId: 'user-1', settings: { apiKey: 'test-token' } };

describe('PostmarkPlugin through the installed Postmark SDK', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(status: number, body: unknown): Promise<void> {
		api = await startLocalApi(() => ({ status, body }));
		restoreFetch = refuseOutsideHosts({ redirect: { 'api.postmarkapp.com': api.url } }).restore;
	}

	it('sends the email and returns the message id Postmark gives', async () => {
		await serve(200, {
			To: 'marie@example.com',
			SubmittedAt: '2030-01-02T10:00:00.000Z',
			MessageID: 'pm-message-1',
			ErrorCode: 0,
			Message: 'OK'
		});

		const result = await new PostmarkPlugin().sendEmail(INPUT, OPTIONS);

		expect(result.providerMessageId).toBe('pm-message-1');
		const [request] = api.requests;
		expect(request.method).toBe('POST');
		expect(request.path).toBe('/email');
		expect(request.headers['x-postmark-server-token']).toBe('test-token');
		expect(request.json).toMatchObject({
			From: 'Garden Orders <orders@example.com>',
			To: 'marie@example.com, paul@example.com',
			Subject: 'Your seed order',
			TextBody: 'Twenty trays are on their way.',
			ReplyTo: 'help@example.com',
			Headers: [{ Name: 'In-Reply-To', Value: '<order-17@example.com>' }]
		});
	});

	it('reports the code and reason Postmark gives when it refuses the email', async () => {
		await serve(422, { ErrorCode: 300, Message: "Invalid 'To' address: 'marie'." });

		await expect(new PostmarkPlugin().sendEmail(INPUT, OPTIONS)).rejects.toThrow(
			"Postmark send failed (300): Invalid 'To' address: 'marie'."
		);
	});
});
