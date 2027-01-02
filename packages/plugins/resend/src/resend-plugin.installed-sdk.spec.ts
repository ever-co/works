/**
 * The plugin through the installed `resend` SDK, against a local HTTP server that answers like
 * Resend. `resend-plugin.spec.ts` replaces the SDK with a double, so only this suite sees an SDK
 * update that changes the request or the answer.
 */
import { refuseOutsideHosts, startLocalApi, type LocalApi } from '@ever-works/plugin/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ResendPlugin } from './resend-plugin.js';

const INPUT = {
	from: 'orders@example.com',
	fromName: 'Garden Orders',
	to: ['marie@example.com'],
	subject: 'Your seed order',
	bodyText: 'Twenty trays are on their way.',
	replyTo: 'help@example.com',
	metadata: { order: 'o-17' },
	messageRef: 'ref-17'
};

describe('ResendPlugin through the installed Resend SDK', () => {
	let api: LocalApi;
	let restoreFetch: () => void;
	let baseUrlBefore: string | undefined;

	beforeEach(() => {
		restoreFetch = refuseOutsideHosts().restore;
		baseUrlBefore = process.env.RESEND_BASE_URL;
	});

	afterEach(async () => {
		restoreFetch();
		if (baseUrlBefore === undefined) {
			delete process.env.RESEND_BASE_URL;
		} else {
			process.env.RESEND_BASE_URL = baseUrlBefore;
		}
		await api.close();
	});

	async function serve(status: number, body: unknown): Promise<void> {
		api = await startLocalApi(() => ({ status, body }));
		process.env.RESEND_BASE_URL = api.url;
	}

	it('sends the email with its idempotency key and returns the id Resend gives', async () => {
		await serve(200, { id: 'rs-email-1' });

		const result = await new ResendPlugin().sendEmail(INPUT, {
			userId: 'user-1',
			settings: { apiKey: 'test-key' }
		});

		expect(result.providerMessageId).toBe('rs-email-1');
		const [request] = api.requests;
		expect(request.method).toBe('POST');
		expect(request.path).toBe('/emails');
		expect(request.headers.authorization).toBe('Bearer test-key');
		expect(request.headers['idempotency-key']).toBe('ref-17');
		expect(request.json).toMatchObject({
			from: 'Garden Orders <orders@example.com>',
			to: ['marie@example.com'],
			subject: 'Your seed order',
			text: 'Twenty trays are on their way.',
			reply_to: 'help@example.com',
			tags: [{ name: 'order', value: 'o-17' }]
		});
	});

	it('reports the reason Resend gives when it refuses the email', async () => {
		await serve(422, { statusCode: 422, name: 'validation_error', message: 'Invalid `to` field.' });

		await expect(
			new ResendPlugin().sendEmail(INPUT, { userId: 'user-1', settings: { apiKey: 'test-key' } })
		).rejects.toThrow('Resend send failed (validation_error): Invalid `to` field.');
	});
});
