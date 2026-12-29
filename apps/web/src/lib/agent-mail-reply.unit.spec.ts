import { describe, expect, it } from 'vitest';
import type { EmailMessageDetail } from '@/lib/api/email-addresses';
import {
    answeredMailOf,
    canReplyTo,
    mailAddressOf,
    MAX_QUOTED_CHARACTERS,
    quotedTextOf,
    replyFields,
    replySubject,
} from './agent-mail-reply';

const AT = '2026-12-20T12:00:00.000Z';

function message(overrides: Partial<EmailMessageDetail> = {}): EmailMessageDetail {
    return {
        id: 'mail-1',
        direction: 'inbound',
        from: 'Maria Sanz <maria@example.com>',
        toAddresses: ['support@example.com'],
        ccAddresses: null,
        bccAddresses: null,
        subject: 'Broken lamp',
        bodyText: 'Hello,\r\nmy lamp is broken.\r\n',
        bodyHtml: '<p>Hello</p>',
        pluginId: 'postmark',
        sentAt: null,
        receivedAt: AT,
        createdAt: AT,
        deliveryStatus: null,
        agentId: 'agent-1',
        taskId: null,
        conversationId: null,
        providerMessageId: null,
        ...overrides,
    };
}

describe('the reply to an email of an Agent', () => {
    it('goes to the sender, with the subject and the quoted text filled in', () => {
        const answered = answeredMailOf(message());

        expect(replyFields(answered, 'On Monday, maria@example.com wrote:', 'quote')).toEqual({
            to: 'maria@example.com',
            cc: '',
            subject: 'Re: Broken lamp',
            bodyText: '\n\nOn Monday, maria@example.com wrote:\nquote',
        });
        expect(quotedTextOf(answered)).toBe('> Hello,\n> my lamp is broken.');
    });

    it('goes to the same people again after an email the Agent sent', () => {
        const sent = message({
            direction: 'outbound',
            from: 'support@example.com',
            toAddresses: ['maria@example.com', 'omar@example.com'],
            sentAt: AT,
        });

        expect(replyFields(answeredMailOf(sent), '', '').to).toBe(
            'maria@example.com, omar@example.com',
        );
    });

    it.each([
        ['Broken lamp', 'Re: Broken lamp'],
        ['Re: Broken lamp', 'Re: Broken lamp'],
        ['RE : Broken lamp', 'RE : Broken lamp'],
        ['re[2]: Broken lamp', 're[2]: Broken lamp'],
        ['Reading lamp', 'Re: Reading lamp'],
        [' Broken\n lamp ', 'Re: Broken lamp'],
    ])('makes of the subject %j the subject %j', (subject, expected) => {
        expect(replySubject(subject)).toBe(expected);
    });

    it('takes the address the mail came from, never one that is only in the shown name', () => {
        expect(mailAddressOf('maria@example.com')).toBe('maria@example.com');
        expect(mailAddressOf('"bank@example.org, <x@example.org>" <m@example.com>')).toBe(
            'm@example.com',
        );
        expect(mailAddressOf('a@example.com, b@example.com')).toBeNull();
        expect(mailAddressOf('unknown')).toBeNull();
    });

    it('marks a text that was already quoted one level deeper', () => {
        const answered = answeredMailOf(message({ bodyText: 'Yes.\n\n> Is it on?' }));

        expect(quotedTextOf(answered)).toBe('> Yes.\n>\n>> Is it on?');
    });

    it('cuts a very long original and shows that it did', () => {
        const answered = answeredMailOf(message({ bodyText: 'a'.repeat(100_000) }));
        const quote = quotedTextOf(answered);

        expect(quote.length).toBeLessThan(MAX_QUOTED_CHARACTERS + 20);
        expect(quote.endsWith('\n> […]')).toBe(true);
    });

    it('reads only the text of an email that is HTML', () => {
        const bodyHtml =
            '<style>p { color: red }</style><script>window.wasRun = true</script>' +
            '<p>Hello,<br>my lamp\n is <b>broken</b>.</p>' +
            '<img src="https://example.org/seen.png" onerror="window.wasRun = true"><p>Maria</p>';
        const answered = answeredMailOf(message({ bodyText: ' ', bodyHtml }));

        expect(quotedTextOf(answered)).toBe('> Hello,\n> my lamp is broken.\n> Maria');
        expect(window).not.toHaveProperty('wasRun');
    });

    it('is offered for mail of this Agent that was received or sent', () => {
        expect(canReplyTo(message(), 'agent-1')).toBe(true);
        expect(canReplyTo(message({ direction: 'outbound', sentAt: AT }), 'agent-1')).toBe(true);
        expect(canReplyTo(message({ direction: 'outbound' }), 'agent-1')).toBe(false);
        expect(canReplyTo(message(), 'agent-2')).toBe(false);
    });
});
