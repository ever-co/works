import { describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/react';
import {
    escapeHeadingClosingSequence,
    escapeMarkdownText,
    MarkdownText,
    type TextPosition,
} from './markdown-text';
import { richMarkdownExtensions } from './rich-markdown';

const MID_LINE: TextPosition = { startsLine: false, endsLine: false };
const WHOLE_LINE: TextPosition = { startsLine: true, endsLine: true };

describe('escapeMarkdownText', () => {
    it.each([
        ['p95 < 200 ms', 'p95 < 200 ms'],
        ['x > y, A -> B, a <-> b, a <= b, 1 < 2', 'x > y, A -> B, a <-> b, a <= b, 1 < 2'],
        ['AT&T, Q&A, a & b, &&, &nbsp, & ;', 'AT&T, Q&A, a & b, &&, &nbsp, & ;'],
        ['emoji 🚀 < ✨', 'emoji 🚀 < ✨'],
    ])('writes %j as typed', (text, written) => {
        expect(escapeMarkdownText(text, WHOLE_LINE)).toBe(written);
    });

    it.each([
        ['&lt;', '&amp;lt;'],
        ['&amp;', '&amp;amp;'],
        ['&#60;', '&amp;#60;'],
        ['&#x3C; &#X3c;', '&amp;#x3C; &amp;#X3c;'],
        ['&CounterClockwiseContourIntegral;', '&amp;CounterClockwiseContourIntegral;'],
    ])('escapes the & of a character reference: %j', (text, written) => {
        expect(escapeMarkdownText(text, MID_LINE)).toBe(written);
    });

    it.each([
        ['<b>', '&lt;b>'],
        ['x<y', 'x&lt;y'],
        ['</p>', '&lt;/p>'],
        ['<!-- c -->', '&lt;!-- c -->'],
        ['<![CDATA[x]]>', '&lt;![CDATA[x]]>'],
        ['<?php ?>', '&lt;?php ?>'],
        ['<https://ever.works>', '&lt;https://ever.works>'],
        ['<1.team+x@ever.works>', '&lt;1.team+x@ever.works>'],
        ['<-x@y.z>', '&lt;-x@y.z>'],
    ])('escapes a < that could open HTML or an autolink: %j', (text, written) => {
        expect(escapeMarkdownText(text, MID_LINE)).toBe(written);
    });

    it('escapes a < that ends the text only when more of the line follows', () => {
        expect(escapeMarkdownText('a <', WHOLE_LINE)).toBe('a <');
        expect(escapeMarkdownText('a <', MID_LINE)).toBe('a &lt;');
    });

    it('escapes a > only where it starts a line', () => {
        expect(escapeMarkdownText('> quote?', WHOLE_LINE)).toBe('&gt; quote?');
        // The tab that starts the line is escaped too (below).
        expect(escapeMarkdownText('  \t> quote?', WHOLE_LINE)).toBe('  &#9;&gt; quote?');
        expect(escapeMarkdownText('> mid-line', MID_LINE)).toBe('> mid-line');
        expect(escapeMarkdownText('a\n> b', MID_LINE)).toBe('a\n&gt; b');
        expect(escapeMarkdownText('a > b >', WHOLE_LINE)).toBe('a > b >');
    });

    it('escapes a tab only where it starts a line', () => {
        expect(escapeMarkdownText('\tindented?', WHOLE_LINE)).toBe('&#9;indented?');
        expect(escapeMarkdownText(' \t\t x', WHOLE_LINE)).toBe(' &#9;&#9; x');
        expect(escapeMarkdownText('a\n\tb', MID_LINE)).toBe('a\n&#9;b');
        expect(escapeMarkdownText('\tmid-line', MID_LINE)).toBe('\tmid-line');
        expect(escapeMarkdownText('a\tb \t c\t', WHOLE_LINE)).toBe('a\tb \t c\t');
    });
});

describe('escapeHeadingClosingSequence', () => {
    it.each([
        ['One #', '# ', 'One \\#'],
        ['Issue ###', '# ', 'Issue \\###'],
        ['tab\t#', '# ', 'tab\t\\#'],
        ['spaces after #  \t', '# ', 'spaces after \\#  \t'],
        ['a # b #', '# ', 'a # b \\#'],
        // The space before the run was written before the text.
        ['#', '# ', '\\#'],
        ['##', '## One ', '\\##'],
        ['#', '# **One** ', '\\#'],
    ])('escapes the run that would close the heading: %j after %j', (written, before, escaped) => {
        expect(escapeHeadingClosingSequence(written, before)).toBe(escaped);
    });

    it.each([
        ['C#', '# '],
        ['#', '# **One**'],
        ['C # x', '# '],
        ['#x', '# '],
        ['Ends with \\\\#', '# '],
        ['no hash', '# '],
        ['', '# '],
    ])('leaves %j after %j as written', (written, before) => {
        expect(escapeHeadingClosingSequence(written, before)).toBe(written);
    });
});

describe('MarkdownText', () => {
    // One text writer for every variant (and the KB editor): a second node named
    // `text` would make Tiptap warn and keep only one of them.
    it.each(['document', 'lines', 'inline'] as const)(
        'is the one text node of the %s variant',
        (variant) => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const editor = new Editor({ extensions: richMarkdownExtensions({ variant }) });
            try {
                const texts = editor.extensionManager.extensions.filter(
                    (extension) => extension.name === 'text',
                );
                expect(texts).toEqual([MarkdownText]);
                const duplicates = warn.mock.calls.filter((call) =>
                    String(call[0]).includes('Duplicate extension names'),
                );
                expect(duplicates).toEqual([]);
            } finally {
                editor.destroy();
                warn.mockRestore();
            }
        },
    );
});
