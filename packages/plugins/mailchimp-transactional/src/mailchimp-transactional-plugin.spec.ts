import { describe, it, expect, beforeEach, vi } from 'vitest';

// `vi.hoisted` so the mock fns are initialized before vitest's hoisted
// `vi.mock` factory + the (also hoisted) impl import reference them.
const { sendMock, factoryMock } = vi.hoisted(() => {
	const sendMock = vi.fn();
	return { sendMock, factoryMock: vi.fn(() => ({ messages: { send: sendMock } })) };
});

vi.mock('@mailchimp/mailchimp_transactional', () => ({
	default: factoryMock
}));

import { MailchimpTransactionalPlugin } from './mailchimp-transactional-plugin.js';

describe('MailchimpTransactionalPlugin', () => {
	let plugin: MailchimpTransactionalPlugin;

	beforeEach(() => {
		plugin = new MailchimpTransactionalPlugin();
		process.env.MANDRILL_API_KEY = 'test-key';
		sendMock.mockReset();
		factoryMock.mockClear();
	});

	it('declares the email-outbound capability', () => {
		expect(plugin.capabilities).toContain('email-outbound');
		expect(plugin.id).toBe('mailchimp-transactional');
	});

	it('sends via the SDK (messages.send) and reads the first _id', async () => {
		sendMock.mockResolvedValueOnce([{ email: 'b@example.com', status: 'sent', _id: 'mand-1' }]);

		const result = await plugin.sendEmail(
			{
				from: 'a@example.com',
				to: ['b@example.com'],
				cc: ['c@example.com'],
				subject: 'hi',
				bodyText: 'hi',
				messageRef: 'ref-1'
			},
			{ userId: 'u' }
		);

		expect(result.providerMessageId).toBe('mand-1');
		expect(result.accepted).toContain('b@example.com');
		expect(factoryMock).toHaveBeenCalledWith('test-key');
		const body = sendMock.mock.calls[0][0];
		expect(body.message.to).toEqual([
			{ email: 'b@example.com', type: 'to' },
			{ email: 'c@example.com', type: 'cc' }
		]);
	});

	it('forwards EmailSendInput.headers beside Reply-To (EW-P4-3 RFC threading)', async () => {
		sendMock.mockResolvedValueOnce([{ _id: 'md-h', email: 'b@example.com', status: 'sent' }]);
		await plugin.sendEmail(
			{
				from: 'a@example.com',
				to: ['b@example.com'],
				subject: 'Re: hi',
				bodyText: 'hi',
				replyTo: 'reply@acme.test',
				messageRef: 'ref-thread',
				headers: {
					'Message-ID': '<out-1@acme.test>',
					'In-Reply-To': '<in-1@client.test>',
					References: '<root@client.test> <in-1@client.test>'
				}
			},
			{ userId: 'u' }
		);
		expect(sendMock.mock.calls[0][0].message.headers).toEqual({
			...{
				'Message-ID': '<out-1@acme.test>',
				'In-Reply-To': '<in-1@client.test>',
				References: '<root@client.test> <in-1@client.test>'
			},
			'Reply-To': 'reply@acme.test'
		});
	});

	it('surfaces per-recipient rejections in the result', async () => {
		sendMock.mockResolvedValueOnce([
			{ email: 'ok@example.com', status: 'queued', _id: 'mand-2' },
			{ email: 'bad@example.com', status: 'rejected', reject_reason: 'hard-bounce' }
		]);

		const result = await plugin.sendEmail(
			{
				from: 'a@x.com',
				to: ['ok@example.com', 'bad@example.com'],
				subject: 's',
				bodyText: 't',
				messageRef: 'r2'
			},
			{ userId: 'u' }
		);
		expect(result.accepted).toEqual(['ok@example.com']);
		expect(result.rejected).toEqual([{ address: 'bad@example.com', reason: 'hard-bounce' }]);
	});

	it("throws Mandrill's reasons when every recipient is refused", async () => {
		sendMock.mockResolvedValueOnce([
			{ email: 'rosa@example.com', status: 'rejected', reject_reason: 'hard-bounce', _id: 'mand-3' },
			{ email: 'tomas@example.com', status: 'rejected', reject_reason: 'hard-bounce', _id: 'mand-4' },
			{ email: 'ines@example.com', status: 'invalid', _id: 'mand-5' }
		]);

		await expect(
			plugin.sendEmail(
				{
					from: 'garden@example.com',
					to: ['rosa@example.com', 'tomas@example.com'],
					cc: ['ines@example.com'],
					subject: 'Seed swap',
					bodyText: 'Sunday at ten',
					messageRef: 'r-all-refused'
				},
				{ userId: 'u' }
			)
		).rejects.toThrow('Mailchimp Transactional refused every recipient: hard-bounce, invalid');
	});

	it('sends again when the same messageRef comes back after every recipient was refused', async () => {
		sendMock
			.mockResolvedValueOnce([{ email: 'rosa@example.com', status: 'rejected', reject_reason: 'soft-bounce' }])
			.mockResolvedValueOnce([{ email: 'rosa@example.com', status: 'sent', _id: 'mand-6' }]);
		const input = {
			from: 'garden@example.com',
			to: ['rosa@example.com'],
			subject: 'Seed swap',
			bodyText: 'Sunday at ten',
			messageRef: 'r-retry'
		};

		await expect(plugin.sendEmail(input, { userId: 'u' })).rejects.toThrow('soft-bounce');
		const retried = await plugin.sendEmail(input, { userId: 'u' });

		expect(sendMock).toHaveBeenCalledTimes(2);
		expect(retried).toMatchObject({ providerMessageId: 'mand-6', accepted: ['rosa@example.com'], rejected: [] });
	});

	it('throws on a Mandrill error envelope (SDK resolves, does not reject)', async () => {
		sendMock.mockResolvedValueOnce({ status: 'error', code: -1, name: 'Invalid_Key', message: 'Invalid API key' });

		await expect(
			plugin.sendEmail(
				{ from: 'a@x.com', to: ['b@x.com'], subject: 's', bodyText: 't', messageRef: 'r-err' },
				{ userId: 'u' }
			)
		).rejects.toThrow(/Invalid_Key.*Invalid API key/);
	});

	it("throws Mandrill's reason when the SDK resolves with its HTTP client's error", async () => {
		const refused = Object.assign(new Error('Request failed with status code 500'), {
			name: 'AxiosError',
			response: {
				status: 500,
				data: { status: 'error', code: -1, name: 'Invalid_Key', message: 'Invalid API key' }
			}
		});
		sendMock.mockResolvedValueOnce(refused);

		await expect(
			plugin.sendEmail(
				{ from: 'a@x.com', to: ['b@x.com'], subject: 's', bodyText: 't', messageRef: 'r-axios' },
				{ userId: 'u' }
			)
		).rejects.toThrow('Mailchimp Transactional send failed (Invalid_Key): Invalid API key');
	});

	it('serves a repeated messageRef from the idempotency cache', async () => {
		sendMock.mockResolvedValue([{ email: 'b@x.com', status: 'sent', _id: 'mand-cache' }]);
		const input = { from: 'a@x.com', to: ['b@x.com'], subject: 's', bodyText: 't', messageRef: 'r-cache' };
		await plugin.sendEmail(input, { userId: 'u' });
		await plugin.sendEmail(input, { userId: 'u' });
		expect(sendMock).toHaveBeenCalledTimes(1);
	});

	it('does NOT serve a cached result across different userIds (tenant isolation)', async () => {
		// Security: the local idempotency cache key is scoped by
		// options.userId/workId — the same messageRef from two different users
		// must trigger two real sends, never leak user A's cached result to B.
		sendMock.mockResolvedValue([{ email: 'b@x.com', status: 'sent', _id: 'mand-scoped' }]);
		const input = { from: 'a@x.com', to: ['b@x.com'], subject: 's', bodyText: 't', messageRef: 'r-shared' };
		await plugin.sendEmail(input, { userId: 'user-a' });
		await plugin.sendEmail(input, { userId: 'user-b' });
		expect(sendMock).toHaveBeenCalledTimes(2);
	});
});
