import type { EmailMessageDetail } from '@/lib/api/email-addresses';

/** What the composer of an Agent's inbox holds. */
export interface MailFields {
    to: string;
    cc: string;
    subject: string;
    bodyText: string;
}

export const EMPTY_MAIL: MailFields = { to: '', cc: '', subject: '', bodyText: '' };

/** The parts of an email that a reply to it needs. */
export interface AnsweredMail {
    id: string;
    direction: EmailMessageDetail['direction'];
    from: string;
    toAddresses: string[];
    subject: string;
    bodyText: string;
    /** Only when the email has no plain text. */
    bodyHtml: string | null;
    when: string;
}

/** What the API accepts as a subject. */
const MAX_SUBJECT_CHARACTERS = 998;

/** A longer original is cut, so that the reply stays below what a server action takes. */
export const MAX_QUOTED_CHARACTERS = 20_000;

const BARE_ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const REPLY_PREFIX = /^re(\[\d+\])?\s*:/i;
const PARTS_WITHOUT_TEXT = 'head, script, style, template, noscript';
const PARTS_THAT_END_A_LINE = 'p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote, pre';

/** A draft that was not sent is approved or discarded, and answers nobody. */
export function canReplyTo(message: EmailMessageDetail, agentId: string): boolean {
    if (message.agentId !== agentId) return false;
    if (message.direction === 'inbound') return true;
    return message.sentAt !== null;
}

function htmlWithoutPlainText(message: EmailMessageDetail): string | null {
    const hasPlainText = message.bodyText.trim() !== '';
    if (hasPlainText) return null;
    return message.bodyHtml;
}

export function answeredMailOf(message: EmailMessageDetail): AnsweredMail {
    return {
        id: message.id,
        direction: message.direction,
        from: message.from,
        toAddresses: message.toAddresses,
        subject: message.subject,
        bodyText: message.bodyText,
        bodyHtml: htmlWithoutPlainText(message),
        when: message.receivedAt ?? message.sentAt ?? message.createdAt,
    };
}

/** `maria@example.com` out of `Maria <maria@example.com>`. `null` when there is no clear address. */
export function mailAddressOf(sender: string): string | null {
    let address = sender.trim();
    const start = address.lastIndexOf('<');
    const end = address.lastIndexOf('>');
    const isInBrackets = start !== -1 && end > start;
    if (isInBrackets) address = address.slice(start + 1, end).trim();
    if (!BARE_ADDRESS.test(address)) return null;
    return address;
}

function recipientsOf(answered: AnsweredMail): string {
    if (answered.direction === 'outbound') return answered.toAddresses.join(', ');
    return mailAddressOf(answered.from) ?? '';
}

export function replySubject(subject: string): string {
    const clean = subject.replace(/\s+/g, ' ').trim();
    if (REPLY_PREFIX.test(clean)) return clean;
    return `Re: ${clean}`.slice(0, MAX_SUBJECT_CHARACTERS).trimEnd();
}

/**
 * The text of an HTML email. It is read in a document of its own that is never shown: nothing in it
 * runs, and none of its pictures or styles are loaded. Empty on the server, which has no such reader.
 */
function textOfHtml(html: string): string {
    if (typeof DOMParser === 'undefined') return '';
    const page = new DOMParser().parseFromString(html.replace(/\s+/g, ' '), 'text/html');
    page.querySelectorAll(PARTS_WITHOUT_TEXT).forEach((part) => part.remove());
    page.querySelectorAll('br').forEach((lineBreak) => lineBreak.replaceWith('\n'));
    page.querySelectorAll(PARTS_THAT_END_A_LINE).forEach((part) => part.append('\n'));
    const text = page.body.textContent ?? '';
    return text.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
}

function quotedLine(line: string): string {
    if (line === '') return '>';
    if (line.startsWith('>')) return `>${line}`;
    return `> ${line}`;
}

function originalTextOf(answered: AnsweredMail): string {
    if (answered.bodyHtml !== null) return textOfHtml(answered.bodyHtml).trim();
    return answered.bodyText.replace(/\r\n?/g, '\n').trim();
}

function shortened(text: string): string {
    if (text.length <= MAX_QUOTED_CHARACTERS) return text;
    return `${text.slice(0, MAX_QUOTED_CHARACTERS)}\n[…]`;
}

/** The original with `> ` before every line, the way mail programs mark it. */
export function quotedTextOf(answered: AnsweredMail): string {
    const original = originalTextOf(answered);
    if (original === '') return '';
    return shortened(original).split('\n').map(quotedLine).join('\n');
}

/** What the composer starts with. `introduction` is the line above the quote: who wrote, and when. */
export function replyFields(
    answered: AnsweredMail,
    introduction: string,
    quotedText: string,
): MailFields {
    const start = {
        to: recipientsOf(answered),
        cc: '',
        subject: replySubject(answered.subject),
    };
    if (quotedText === '') return { ...start, bodyText: '' };
    return { ...start, bodyText: `\n\n${introduction}\n${quotedText}` };
}
