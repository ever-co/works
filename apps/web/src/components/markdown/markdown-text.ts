import { Node } from '@tiptap/react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { SOFT_BREAK_NODE } from './representable-emphasis';

/**
 * How the rich field writes a text node's `&`, `<` and `>` as Markdown.
 *
 * `tiptap-markdown` (0.9.0) writes EVERY `<` and `>` of a text as `&lt;` /
 * `&gt;` and leaves `&` as it is. Both are wrong for a value people also read
 * as written (Markdown mode, a Goal's rename box, agents, a repository
 * description):
 *  - one edit rewrote every `<` and `>` of the value, untouched paragraphs
 *    too (`Latency < 200 ms` was saved as `Latency &lt; 200 ms`);
 *  - a character reference typed as text was saved as it is, so it was read
 *    back as the character it names: `&lt;` typed in rich text came back as
 *    `<`, `&amp;` as `&`.
 *
 * So a character is escaped only where Markdown would read it as something
 * else:
 *  - a `&` that starts a character reference (`&lt;`, `&#60;`, `&#x3C;`) is
 *    written `&amp;`, so the text reads back as typed;
 *  - a `<` that could open raw HTML, a comment or an autolink (a letter, `/`,
 *    `!` or `?` after it, or an e-mail address up to its `@`) is written
 *    `&lt;`, and so is a `<` that ends the text right before more of the line
 *    (the next text, written after a delimiter, cannot be checked here);
 *  - a `>` that starts a line, behind spaces at most, is written `&gt;`: there
 *    it would start a quote. A line starts at the start of the block and after
 *    a line break (a hard break, or the `document` variant's soft break); a
 *    table cell's text, written after the row's `| `, never starts one;
 *  - a tab that starts a line, behind spaces or tabs at most, is written
 *    `&#9;`: there it is indentation, which starts an indented code block or
 *    is dropped. Every other tab is written as typed (`Name:\tvalue`).
 *
 * Everything else is written as typed: `p95 < 200 ms`, `A -> B`, `x > y`,
 * `AT&T`. Code (a code mark, a code block) never reaches this writer: its
 * text is written as it is, tabs included.
 *
 * A heading's text has one more: a run of `#` that ends the heading, after a
 * space or a tab, is its closing sequence in Markdown, not text
 * ({@link escapeHeadingClosingSequence}).
 */

/** Where a text node sits in the line its block writes. */
export interface TextPosition {
    /** The text begins a line: the start of its block, or right after a line break. */
    startsLine: boolean;
    /** The text ends a line: the end of its block, or right before a line break. */
    endsLine: boolean;
}

/** The name of StarterKit's hard break (Shift+Enter), written `\` and a newline. */
export const HARD_BREAK_NODE = 'hardBreak';

function isLineBreak(node: ProseMirrorNode | null | undefined): boolean {
    return node?.type.name === HARD_BREAK_NODE || node?.type.name === SOFT_BREAK_NODE;
}

/**
 * The {@link TextPosition} of the child at `index` of `parent`. `inTableCell`:
 * the text is in a table cell (the serializer state's `inTable`), one line of
 * inline Markdown that never starts a block.
 */
export function textPosition(
    parent: ProseMirrorNode,
    index: number,
    inTableCell = false,
): TextPosition {
    return {
        startsLine: !inTableCell && (index === 0 || isLineBreak(parent.maybeChild(index - 1))),
        endsLine: index === parent.childCount - 1 || isLineBreak(parent.maybeChild(index + 1)),
    };
}

/** What follows a `&` in a character reference (CommonMark entity and numeric references). */
const CHARACTER_REFERENCE = /#[0-9]{1,7};|#[xX][0-9a-fA-F]{1,6};|[A-Za-z][A-Za-z0-9]{0,31};/y;
/**
 * What follows a `<` that opens raw HTML (a tag, closing tag, comment,
 * declaration or processing instruction), a URI autolink (a scheme starts with
 * a letter) or an e-mail autolink (its local part, up to the `@`).
 */
const OPENS_HTML_OR_AUTOLINK = /[A-Za-z/!?]|[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@/y;

function followedBy(pattern: RegExp, text: string, at: number): boolean {
    pattern.lastIndex = at;
    return pattern.test(text);
}

/** Does the `&` at `at` of `text` start a character reference (`&lt;`, `&#60;`, `&#x3C;`)? */
export function startsCharacterReference(text: string, at: number): boolean {
    return followedBy(CHARACTER_REFERENCE, text, at + 1);
}

/** Is the character at `at` the first of its line, behind spaces or tabs at most? */
function startsLineAt(text: string, at: number, position: TextPosition): boolean {
    let before = at - 1;
    while (before >= 0 && (text[before] === ' ' || text[before] === '\t')) before -= 1;
    return before < 0 ? position.startsLine : text[before] === '\n';
}

/**
 * `text` with each `&`, `<`, `>` and tab escaped only where Markdown would
 * read it as something else (see the module comment). The result goes through
 * the serializer's own escape (`esc`) afterwards, which none of these entities
 * meets.
 */
export function escapeMarkdownText(text: string, position: TextPosition): string {
    return text.replace(/[&<>\t]/g, (char: string, at: number) => {
        if (char === '&') return startsCharacterReference(text, at) ? '&amp;' : '&';
        if (char === '<') {
            const opens =
                followedBy(OPENS_HTML_OR_AUTOLINK, text, at + 1) ||
                (at === text.length - 1 && !position.endsLine);
            return opens ? '&lt;' : '<';
        }
        if (char === '\t') return startsLineAt(text, at, position) ? '&#9;' : '\t';
        return startsLineAt(text, at, position) ? '&gt;' : '>';
    });
}

/**
 * A run of spaces and tabs with a tab in it, in the HTML `markdown-it` writes
 * for a text or a code span. The editor reads that HTML as HTML reads it,
 * every run of whitespace one space; a run set `white-space: pre` is read as
 * it is (prosemirror-model), so a tab is kept.
 */
const TAB_RUN = /[ \t]*\t[ \t]*/g;

function keepTabs(html: string): string {
    return html.includes('\t')
        ? html.replace(TAB_RUN, '<span style="white-space: pre">$&</span>')
        : html;
}

/** What the tab reader uses of `markdown-it`. */
interface MarkdownItRenderer {
    renderer: { rules: Record<string, ((...args: never[]) => string) | undefined> };
}

/** `markdown-it` instances whose text and code spans already keep their tabs. */
const keepingTabs = new WeakSet<object>();

/**
 * The text and code span writers of `markdown-it` (the editor's Markdown
 * reader), each run of whitespace with a tab in it kept as it is
 * ({@link keepTabs}). A code block is a `<pre>`, kept as it is already.
 */
function readTabs(md: MarkdownItRenderer): void {
    if (keepingTabs.has(md)) return;
    keepingTabs.add(md);
    const { rules } = md.renderer;
    for (const name of ['text', 'code_inline']) {
        const render = rules[name];
        if (render) rules[name] = (...args) => keepTabs(render(...args));
    }
}

/**
 * `written`, the Markdown of the text that ends a heading, with the first `#`
 * of a closing sequence escaped. `before`: what the heading wrote before it
 * (its `# ` included).
 *
 * In Markdown (CommonMark ATX headings, and both parsers: markdown-it, the
 * editor's, and micromark, the page's), a run of `#` at the end of a heading,
 * after a space or a tab and before spaces or tabs at most, closes the
 * heading: it is not text. So a heading typed `One #` (or `C #`, `Issue ##`)
 * was saved as `# One #` and read back as "One", and a heading of `#` alone
 * as an empty one. With its first `#` escaped (`# One \#`, `# \#`), the run is
 * text for both. The space may come before the text: the heading's own `# `,
 * a line break written as a space, or the space bold expels after its `**`.
 *
 * A `#` run with no space or tab before it (`C#`), or with more of the heading
 * after it, is text already and is left as written.
 */
export function escapeHeadingClosingSequence(written: string, before: string): string {
    const run = /#+[ \t]*$/.exec(written);
    if (!run) return written;
    const previous = run.index > 0 ? written[run.index - 1] : before.at(-1);
    if (previous !== ' ' && previous !== '\t') return written;
    return `${written.slice(0, run.index)}\\${written.slice(run.index)}`;
}

/**
 * Does the child at `index` of `parent`, a text, end its heading's line? Only
 * line breaks may follow it, which write nothing at the end of a heading
 * ({@link softBreakMarkdown}). A text with a mark never does: the mark's
 * closing delimiter (`**`, `)` of a link) is written after it.
 */
function endsHeading(parent: ProseMirrorNode, index: number, node: ProseMirrorNode): boolean {
    if (parent.type.name !== 'heading' || node.marks.length > 0) return false;
    for (let next = index + 1; next < parent.childCount; next += 1) {
        if (!isLineBreak(parent.child(next))) return false;
    }
    return true;
}

/**
 * What the Markdown writers here use of `tiptap-markdown`'s serializer state
 * (prosemirror-markdown's `MarkdownSerializerState`).
 */
export interface MarkdownSerializerState {
    out: string;
    /** Set while a table's cells are written (`markdown-table.ts`). */
    inTable?: boolean;
    /** Set while a link is written as an `<address>` autolink (`markdown-link.ts`). */
    inAutolink?: boolean;
    /** What starts each line of the block being written: `> ` in a quote, spaces in a list item. */
    delim: string;
    write(content?: string): void;
    text(text: string, escape?: boolean): void;
    esc(text: string, startOfLine?: boolean): string;
}

/**
 * The Markdown for a soft break at `index` of `parent`. Where the break is
 * not between two pieces of one line, writing `\n` would change the text:
 *  - at either edge of its block, line breaks aside (left there by an edit):
 *    nothing, as the page shows nothing there (a `\n` would add a blank line
 *    or a stray newline at the end of the value);
 *  - right after a line break, which already ended the line: nothing. After a
 *    hard break, a `\n` would end the paragraph and leave the hard break's `\`
 *    as text. After a soft break (two left side by side when the text between
 *    them is deleted), a second `\n` would be a blank line, which splits the
 *    paragraph in two on the next load. A paragraph has no empty line in
 *    Markdown, and the page shows a soft break as a space, so one break shows
 *    the same;
 *  - in a heading, which is one line: a space, which is how the page shows a
 *    soft break (a `\n` would move the rest of the heading into a paragraph).
 */
export function softBreakMarkdown(parent: ProseMirrorNode, index: number): string {
    if (atLineEdge(parent, index)) return '';
    return parent.type.name === 'heading' ? ' ' : '\n';
}

/**
 * Is the line break at `index` of `parent` at either edge of its block, line
 * breaks aside, or right after another line break? There it writes nothing
 * ({@link softBreakMarkdown}).
 */
function atLineEdge(parent: ProseMirrorNode, index: number): boolean {
    if (index === 0 || isLineBreak(parent.child(index - 1))) return true;
    let next = index + 1;
    while (next < parent.childCount && isLineBreak(parent.child(next))) next += 1;
    return next === parent.childCount;
}

/**
 * The Markdown for a hard break (Shift+Enter) at `index` of `parent`, in the
 * rich fields and the KB workbench editor (`markdown-starter-kit.ts`):
 *  - `\` and a newline, as `tiptap-markdown` writes it, when more than hard
 *    breaks follows it in its block (nothing otherwise: a block cannot end
 *    with one). A table cell holds no hard break (`markdown-table.ts`).
 *  - in a heading, the soft break's Markdown (a space, or nothing at an edge
 *    of the heading or after another break). A heading is one line in
 *    Markdown, and nothing in it is a line break: `\` and a newline ended the
 *    heading there, so the next load showed the rest of it as a paragraph,
 *    under a heading ending with a `\`. With a space, the next load shows the
 *    heading whole, on one line, as the page shows it; a soft break in a
 *    heading is written the same way, so either break reads back the same.
 */
export function hardBreakMarkdown(parent: ProseMirrorNode, index: number): string {
    if (parent.type.name === 'heading') return softBreakMarkdown(parent, index);
    for (let next = index + 1; next < parent.childCount; next += 1) {
        if (parent.child(next).type.name !== HARD_BREAK_NODE) return '\\\n';
    }
    return '';
}

/**
 * Does the child at `index` of `parent` follow line breaks that ended a line
 * of the Markdown? A line break does when what it writes ends with a newline:
 * a hard break's `\` and newline ({@link hardBreakMarkdown}), a soft break's
 * `\n` ({@link softBreakMarkdown}). In a heading, neither does.
 */
function followsWrittenLineBreak(parent: ProseMirrorNode, index: number): boolean {
    for (let at = index - 1; at >= 0; at -= 1) {
        const name = parent.child(at).type.name;
        if (name === HARD_BREAK_NODE) return hardBreakMarkdown(parent, at).endsWith('\n');
        if (name !== SOFT_BREAK_NODE) return false;
        if (softBreakMarkdown(parent, at) === '\n') return true;
    }
    return false;
}

/**
 * How `esc(text, true)`, written for the first line of a block, is adjusted
 * for a line that continues a paragraph, in order, on the text `esc` escaped.
 */
const CONTINUATION_LINE_STARTS: ReadonlyArray<readonly [RegExp, string]> = [
    // Not a block start there, so written as it was (an untouched line stays
    // byte for byte): a `-` before anything but a space or a run of dashes
    // and spaces (a setext underline, a thematic break), as in `-5 degrees`;
    // and an ordered item not numbered 1 (only a `1.` item can interrupt a
    // paragraph: `2. two` stays text).
    [/^\\-(?!\s|[\s-]*$)/, '-'],
    [/^(\s*(?!0*1\\)\d+)\\\./, '$1.'],
    // Block starts `esc` leaves as they are: a setext underline (`===` makes
    // the line above a heading), an ordered item `1)`, and a bullet or an
    // underline behind spaces.
    [/^(\s*)(=+\s*)$/, '$1\\$2'],
    [/^(\s*0*1)\)(?=\s)/, '$1\\)'],
    [/^(\s+)-(?=\s|[\s-]*$)/, '$1\\-'],
    [/^(\s+)\+(?=\s)/, '$1\\+'],
];

/**
 * A line that can only be a table's delimiter row: `|`, `:`, `-` and spaces,
 * with a `-` and a `|` or a `:` (dashes and spaces alone are a setext
 * underline or a thematic break), not opened by a `-` and a space (a bullet).
 */
const DELIMITER_ROW = /^(?=.*-)(?=.*[|:])\s*(?:[|:]|-(?!\s))[\s|:-]*$/;

/** The cells of a delimiter row, or 0 when a cell is not `-`s with optional `:`s at its ends. */
function delimiterRowCells(line: string): number {
    const cells = line.trim().split('|');
    if (cells.length > 1 && cells[0].trim() === '') cells.shift();
    if (cells.length > 1 && cells[cells.length - 1].trim() === '') cells.pop();
    return cells.every((cell) => /^:?-+:?$/.test(cell.trim())) ? cells.length : 0;
}

/**
 * The cells of `line` as the header row of a table, as each parser counts
 * them (a leading and a trailing `|` open and close the row; an escaped `|`
 * divides nothing): markdown-it, the editor's, needs a `|` in the line and
 * reads a `|` right after any `\` as text; micromark, the page's, also reads
 * `\\` as an escape, so its `\\|` divides.
 */
function headerRowCells(line: string): number[] {
    const row = line.trim();
    return [false, true].map((backslashPairs) => {
        if (!backslashPairs && !row.includes('|')) return 0;
        let dividers = 0;
        let edges = 0;
        for (let at = 0; at < row.length; at += 1) {
            if (row[at] === '\\') {
                if (row[at + 1] === '|' || (backslashPairs && row[at + 1] === '\\')) at += 1;
            } else if (row[at] === '|') {
                dividers += 1;
                if (at === 0) edges += 1;
                if (at === row.length - 1) edges += 1;
            }
        }
        return dividers + 1 - edges;
    });
}

/**
 * The line above the one about to be written (the serializer's output ends
 * with its newline), without the block's line prefix (`> `, a list item's
 * indent or marker, which is as wide).
 */
function lineAbove(state: MarkdownSerializerState): string {
    const end = state.out.length - 1;
    return state.out.slice(state.out.lastIndexOf('\n', end - 1) + 1, end).slice(state.delim.length);
}

/**
 * `text`, escaped as the first text of a line that continues a paragraph:
 * what the serializer escapes at the start of a block (prosemirror-markdown's
 * `esc(text, true)`: `\#`, `\-`, `\+ `, `\*`, `1\.`), adjusted to what starts
 * a block on a continuation line ({@link CONTINUATION_LINE_STARTS}).
 *
 * A line shaped like a table's delimiter row ({@link DELIMITER_ROW}) starts
 * one only under a line with as many cells, which it makes the table's
 * header: its first character is escaped then, and it is written as typed
 * otherwise (`| --- |` under `a | b`). `wholeLine`: the text is the whole
 * line (no formatting or hard break after it, which a delimiter row cannot
 * hold).
 */
function escapeContinuationLineStart(
    state: MarkdownSerializerState,
    text: string,
    wholeLine: boolean,
): string {
    if (DELIMITER_ROW.test(text)) {
        const cells = wholeLine ? delimiterRowCells(text) : 0;
        const formsTable = cells > 0 && headerRowCells(lineAbove(state)).includes(cells);
        return formsTable ? text.replace(/^\s*/, '$&\\') : text;
    }
    return CONTINUATION_LINE_STARTS.reduce(
        (escaped, [start, replacement]) => escaped.replace(start, replacement),
        state.esc(text, true),
    );
}

/**
 * The text node of every rich field variant and of the KB workbench editor
 * (`kb/workbench/TiptapEditor`): StarterKit's, written with
 * {@link escapeMarkdownText} instead of `tiptap-markdown`'s own escape.
 *
 * At the start of a line a line break began (a hard break's `\` and newline,
 * or the `document` variant's soft break), the serializer escaped nothing: it
 * escapes a line start only at the start of a block. So a line typed as
 * `# two`, `- two`, `1. two` or `===` was saved as is and read back as a
 * heading, a list, or a heading made of the line above: the next load changed
 * what the user wrote. It is escaped there as the serializer escapes the start
 * of a block ({@link escapeContinuationLineStart}), and only when the text
 * itself starts the line: a line opened by a delimiter (`**# two**`) is no
 * block start and is left alone. The `lines` and `inline` variants have no
 * line break, so there the text is written as before.
 *
 * The text that ends a heading (nothing but line breaks after it, no mark) has
 * the first `#` of a closing-sequence-like end escaped
 * ({@link escapeHeadingClosingSequence}): `One #` is written `# One \#`.
 *
 * The text of an `<address>` autolink (the KB editor's, `markdown-link.ts`) is
 * its address, which an autolink reads as it is: it is written unescaped, as
 * prosemirror-markdown's own text writer does (`<https://x.com/~team>` was
 * saved as `<https://x.com/\~team>`, a link to another address).
 *
 * A tab in a text or a code span is read as a tab ({@link readTabs}): read
 * through HTML, it was a space, so the first save wrote `Name:\tvalue` as
 * `Name: value`, and a value with a tab in a code span did not open here.
 */
export const MarkdownText = Node.create({
    name: 'text',
    group: 'inline',
    addStorage() {
        return {
            markdown: {
                parse: { setup: readTabs },
                serialize(
                    state: MarkdownSerializerState,
                    node: ProseMirrorNode,
                    parent: ProseMirrorNode,
                    index: number,
                ) {
                    if (state.inAutolink) {
                        state.text(node.text ?? '', false);
                        return;
                    }
                    const position = textPosition(parent, index, state.inTable === true);
                    const text = escapeMarkdownText(node.text ?? '', position);
                    if (endsHeading(parent, index, node)) {
                        // Escaped as `state.text(text)` escapes it (a heading's text is
                        // never at the start of a block: its `# ` is), then its end.
                        const written = state.esc(text, false);
                        state.text(escapeHeadingClosingSequence(written, state.out), false);
                        return;
                    }
                    const startsLine =
                        followsWrittenLineBreak(parent, index) &&
                        // Nothing written since the break's newline (a closing `*`, say).
                        state.out.endsWith('\n');
                    if (!startsLine) {
                        state.text(text);
                        return;
                    }
                    const next = parent.maybeChild(index + 1);
                    const wholeLine = !next || next.type.name === SOFT_BREAK_NODE;
                    state.text(escapeContinuationLineStart(state, text, wholeLine), false);
                },
            },
        };
    },
});
