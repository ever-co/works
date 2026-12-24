/**
 * The plugin through the installed `mailgun.js` SDK, against a local HTTP server that answers like
 * Mailgun. `mailgun-plugin.spec.ts` replaces the SDK with a double, so only this suite sees an SDK
 * update that changes the request or the answer. The plugin always builds the client for a Mailgun
 * host, so the only change made here is the URL the client is built with; the region the plugin
 * chose is kept to check it.
 */
import { startLocalApi, type LocalApi } from '@ever-works/plugin/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MailgunPlugin } from './mailgun-plugin.js';

const localMailgun = vi.hoisted(() => ({ url: '', requestedUrls: [] as string[] }));

vi.mock('mailgun.js', async (importOriginal) => {
	const installed = await importOriginal<typeof import('mailgun.js')>();
	type ClientOptions = Parameters<InstanceType<typeof installed.default>['client']>[0];
	class LocalMailgun extends installed.default {
		client(options: ClientOptions) {
			localMailgun.requestedUrls.push(options.url ?? '');
			return super.client({ ...options, url: localMailgun.url });
		}
	}
	return { ...installed, default: LocalMailgun };
});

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

const OPTIONS = { userId: 'user-1', settings: { apiKey: 'test-key', domain: 'mg.example.com', region: 'eu' } };

describe('MailgunPlugin through the installed Mailgun SDK', () => {
	let api: LocalApi;

	afterEach(async () => {
		localMailgun.requestedUrls = [];
		await api.close();
	});

	async function serve(status: number, body: unknown): Promise<void> {
		api = await startLocalApi(() => ({ status, body }));
		localMailgun.url = api.url;
	}

	it('sends the email for the region and returns the message id without brackets', async () => {
		await serve(200, { id: '<20300102100000.1@mg.example.com>', message: 'Queued. Thank you.' });

		const result = await new MailgunPlugin().sendEmail(INPUT, OPTIONS);

		expect(result.providerMessageId).toBe('20300102100000.1@mg.example.com');
		expect(localMailgun.requestedUrls).toEqual(['https://api.eu.mailgun.net']);
		const [request] = api.requests;
		expect(request.method).toBe('POST');
		expect(request.path).toBe('/v3/mg.example.com/messages');
		const expectedAuth = `Basic ${Buffer.from('api:test-key').toString('base64')}`;
		expect(request.headers.authorization).toBe(expectedAuth);
		expect(request.headers['content-type']).toContain('multipart/form-data');
		const fields: Array<[string, string]> = [
			['from', 'Garden Orders <orders@example.com>'],
			['to', 'marie@example.com'],
			['subject', 'Your seed order'],
			['text', 'Twenty trays are on their way.'],
			['h:Reply-To', 'help@example.com'],
			['v:order', 'o-17']
		];
		for (const [name, value] of fields) {
			expect(request.rawBody).toContain(`name="${name}"\r\n\r\n${value}\r\n`);
		}
	});

	it('reports the status and reason Mailgun gives when it refuses the email', async () => {
		await serve(400, { message: "'to' parameter is not a valid address. please check documentation" });

		await expect(new MailgunPlugin().sendEmail(INPUT, OPTIONS)).rejects.toThrow(
			"Mailgun send failed (400): 'to' parameter is not a valid address. please check documentation"
		);
	});
});
