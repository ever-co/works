import { describe, expect, it } from 'vitest';
import { EMAIL_REPLY_TO_MAX_ADDRESSES, replyToAddresses } from '../capabilities/email-provider.interface.js';

/** The header is written by whoever sent the mail, and an answer goes where it says. */
describe('replyToAddresses', () => {
	it('keeps every plain address once, in the order written', () => {
		const written = [' nina@example.org ', 'help@example.org', 'Nina@Example.org'];
		expect(replyToAddresses(written)).toEqual(['nina@example.org', 'help@example.org']);
	});

	it.each([
		'',
		'nina',
		'nina@',
		'@example.org',
		'nina@localhost',
		'nina@example.org.',
		'Nina <nina@example.org>',
		'nina@example.org,other@example.org',
		'nina@example.org\r\nBcc: other@example.org',
		'nina@home@example.org',
		`${'n'.repeat(250)}@example.org`
	])('leaves out %j', (written) => {
		expect(replyToAddresses([written])).toEqual([]);
	});

	it('answers nothing for a message without the header', () => {
		expect(replyToAddresses(undefined)).toEqual([]);
	});

	it('stops at the limit', () => {
		const many = Array.from({ length: 25 }, (_, index) => `person-${index}@example.org`);
		expect(replyToAddresses(many)).toEqual(many.slice(0, EMAIL_REPLY_TO_MAX_ADDRESSES));
	});
});
