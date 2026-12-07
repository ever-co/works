/**
 * Unit spec for the MailHog helper's body decoder (`decodedMessageBody`).
 *
 * MailHog's API hands back a message's top-level headers and its raw on-the-wire
 * body. Specs fish tokens and links out of that body, so the decoder must undo
 * every transfer encoding, part by part for a multipart message (mailer 4 sends
 * html + text as `multipart/alternative`), and leave everything else verbatim.
 * RFC 2046: the preamble before the first boundary and the epilogue after the
 * close delimiter belong to no part.
 */
import { describe, expect, it } from 'vitest';

import { decodedMessageBody, type MailhogMessage } from '../mailhog';

function message(headers: Record<string, string>, body: string): MailhogMessage {
    return {
        Content: {
            Headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, [v]])),
            Body: body,
            Size: body.length,
            MIME: null,
        },
    } as unknown as MailhogMessage;
}

const alternative = { 'Content-Type': 'multipart/alternative; boundary="b1"' };

/** Two parts as nodemailer writes them: a quoted-printable text part and an html part. */
const TWO_PARTS = [
    'preamble here',
    '--b1',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'qp token=3Dab=',
    'cd',
    '--b1',
    'Content-Type: text/html',
    '',
    '<a>x</a>',
    '--b1--',
    '',
].join('\n');

describe('decodedMessageBody', () => {
    it('decodes a quoted-printable single-part body (soft breaks and =XX)', () => {
        const body = 'see http://x.test/?token=3D0123=\n4567 now';
        expect(
            decodedMessageBody(message({ 'Content-Transfer-Encoding': 'quoted-printable' }, body)),
        ).toBe('see http://x.test/?token=01234567 now');
    });

    it('decodes each part of a multipart body by its own encoding, without the preamble', () => {
        expect(decodedMessageBody(message(alternative, TWO_PARTS))).toBe('qp token=abcd\n<a>x</a>');
    });

    it('decodes a base64 part', () => {
        const body = `--b1\nContent-Type: text/plain\nContent-Transfer-Encoding: base64\n\n${Buffer.from('Ünïcödé token=ab').toString('base64')}\n--b1--\n`;
        expect(decodedMessageBody(message(alternative, body))).toBe('Ünïcödé token=ab');
    });

    it('keeps a part with no header lines verbatim (RFC 2046 default text/plain)', () => {
        const body =
            '--b1\n\nplain token=ab12=3D\n--b1\nContent-Transfer-Encoding: quoted-printable\n\nqp token=3Dcd=\n3456\n--b1--\n';
        expect(decodedMessageBody(message(alternative, body))).toBe(
            'plain token=ab12=3D\nqp token=cd3456',
        );
    });

    it('keeps a non-MIME and a 7bit body verbatim', () => {
        const body = 'link ?token=ab12=3D and a trailing =';
        expect(decodedMessageBody(message({}, body))).toBe(body);
        expect(
            decodedMessageBody(
                message(
                    { 'Content-Type': 'text/plain', 'Content-Transfer-Encoding': '7bit' },
                    body,
                ),
            ),
        ).toBe(body);
    });

    it.each([
        ['a one-line epilogue', 'EPILOGUE\n'],
        ['an epilogue with a blank line', 'EPI-HEAD\n\nEPI-BODY\n'],
    ])('drops %s after the close delimiter', (_label, epilogue) => {
        expect(decodedMessageBody(message(alternative, TWO_PARTS + epilogue))).toBe(
            'qp token=abcd\n<a>x</a>',
        );
    });

    it('drops the epilogue of a CRLF body, after a close delimiter with trailing whitespace', () => {
        const body = (TWO_PARTS.replace('--b1--', '--b1-- \t') + 'EPI-HEAD\n\nEPI-BODY\n').replace(
            /\n/g,
            '\r\n',
        );
        expect(decodedMessageBody(message(alternative, body))).toBe('qp token=abcd\n<a>x</a>');
    });

    it('drops the epilogue at every level of a nested multipart', () => {
        const inner =
            '--in\nContent-Type: text/plain\n\ninner plain\n--in--\nINNER-EPI\n\nINNER-EPI-BODY\n';
        const body = [
            '--out',
            'Content-Type: multipart/alternative; boundary="in"',
            '',
            `${inner}--out`,
            'Content-Type: text/plain',
            'Content-Transfer-Encoding: base64',
            '',
            Buffer.from('b64 part').toString('base64'),
            '--out--',
            'OUTER-EPI',
            '',
            'OUTER-EPI-BODY',
            '',
        ].join('\n');
        expect(
            decodedMessageBody(message({ 'Content-Type': 'multipart/mixed; boundary=out' }, body)),
        ).toBe('inner plain\nb64 part');
    });

    it('does not split on a line that only starts with the boundary', () => {
        const body = '--b1\nContent-Type: text/plain\n\nline --b1x stays\n--b1x\n--b1--\n';
        expect(decodedMessageBody(message(alternative, body))).toBe('line --b1x stays\n--b1x');
    });

    it('reads a multipart body with no parts as empty', () => {
        expect(decodedMessageBody(message(alternative, '--b1--\nEPI\n\nEPI-BODY\n'))).toBe('');
    });
});
