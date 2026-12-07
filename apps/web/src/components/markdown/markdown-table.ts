import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { rendersTheSame } from '@/lib/markdown/markdown-equivalence';

/**
 * GFM tables in the rich field's `document` variant.
 *
 * A GFM table is one line per row, one line of inline Markdown per cell, a
 * header row, and an alignment per column. The editor holds exactly that:
 *  - a cell holds one paragraph (`content: 'paragraph'`), so Enter, a list or
 *    a heading never starts a second block in it;
 *  - a document change that would leave a table Markdown cannot write (merged
 *    cells, a line break in a cell, a header cell in a body row, rows of
 *    different lengths: a pasted HTML table, say) is refused
 *    ({@link isWritableTable}), so a table is never saved as something else;
 *  - a column's alignment is its header cell's `align` (Tiptap reads it from
 *    the HTML `markdown-it` writes for `:---:`), written back in the
 *    delimiter row.
 *
 * A table is written `| a | b |` / `| --- | --- |`, with a `|` in a cell
 * escaped as `\|` (in text, code and a link's address alike, as GFM splits
 * the row before it reads the cell). A table that still renders as its source
 * did (an untouched one, or one edited and changed back) is written as its
 * source, byte for byte: padded columns, `|---|` rows and missing edge pipes
 * stay as they were typed. The source is the table's lines as `markdown-it`
 * read them, without the markers of the list item or quote the table is in
 * (their indent, `> `): the writer puts its own before each line, as for any
 * block there. So a table in a list or a quote is kept as typed too, and an
 * edited one stays in its list item or quote.
 *
 * A value whose table the editor cannot hold as it renders (an HTML table, a
 * `<br>` in a cell…) fails the round-trip guard (`loadRichContent`) and opens
 * in Markdown mode.
 */

/** What the table writer uses of `tiptap-markdown`'s serializer state (prosemirror-markdown's). */
interface TableSerializerState {
    nodes: unknown;
    marks: unknown;
    options: Record<string, unknown>;
    out: string;
    inTable?: boolean;
    write(content?: string): void;
    ensureNewLine(): void;
    closeBlock(node: ProseMirrorNode): void;
    renderInline(parent: ProseMirrorNode, fromBlockStart?: boolean): void;
}

type TableSerializerStateClass = new (
    nodes: unknown,
    marks: unknown,
    options: Record<string, unknown>,
) => TableSerializerState;

/** What the source capture uses of `markdown-it`. */
interface MarkdownItToken {
    type: string;
    map: [number, number] | null;
    attrSet(name: string, value: string): void;
}

/**
 * `markdown-it`'s block state, per line: where it begins (`bMarks`, past the
 * markers of the quotes it is in), where its text begins (`tShift` further)
 * and its indent in columns (`sCount`), against the indent of the list item
 * being read (`blkIndent`).
 */
interface MarkdownItBlockState {
    src: string;
    tokens: MarkdownItToken[];
    bMarks: number[];
    eMarks: number[];
    tShift: number[];
    sCount: number[];
    blkIndent: number;
}

type MarkdownItBlockRule = (
    state: MarkdownItBlockState,
    startLine: number,
    endLine: number,
    silent: boolean,
) => boolean;

interface MarkdownIt {
    block: {
        ruler: {
            __rules__: Array<{ name: string; fn: MarkdownItBlockRule; alt: string[] }>;
            at(name: string, rule: MarkdownItBlockRule, options: { alt: string[] }): void;
        };
    };
}

const SOURCE_ATTRIBUTE = 'data-markdown-source';

/**
 * Code, written as it is: a `\|` there cannot be written in a cell. (A link's
 * address can: its `\` is escaped before its `|`, `markdown-link.ts`.)
 */
const BACKSLASH_PIPE = /\\\|/;

function hasMark(node: ProseMirrorNode, name: string): boolean {
    return node.marks.some((mark) => mark.type.name === name);
}

function isWritableCell(cell: ProseMirrorNode, header: boolean): boolean {
    if (cell.type.name !== (header ? 'tableHeader' : 'tableCell')) return false;
    if (cell.attrs.colspan !== 1 || cell.attrs.rowspan !== 1) return false;
    const paragraph = cell.firstChild;
    if (cell.childCount !== 1 || paragraph?.type.name !== 'paragraph') return false;
    let writable = true;
    paragraph.forEach((child) => {
        // A cell is one line: no hard or soft break, no newline in its text.
        if (!child.isText || /[\r\n]/.test(child.text ?? '')) writable = false;
        else if (hasMark(child, 'code') && BACKSLASH_PIPE.test(child.text ?? '')) writable = false;
    });
    return writable;
}

/**
 * Can this table be written as a GFM table that renders as it shows? A header
 * row of header cells, body rows of plain cells, every row as long as the
 * header, no merged cell, one line of text per cell.
 */
export function isWritableTable(table: ProseMirrorNode): boolean {
    const header = table.firstChild;
    if (!header || header.childCount === 0) return false;
    let writable = true;
    table.forEach((row, _offset, rowIndex) => {
        if (!writable) return;
        if (row.childCount !== header.childCount) {
            writable = false;
            return;
        }
        row.forEach((cell) => {
            if (writable && !isWritableCell(cell, rowIndex === 0)) writable = false;
        });
    });
    return writable;
}

function everyTableWritable(doc: ProseMirrorNode): boolean {
    let writable = true;
    doc.descendants((node) => {
        if (!writable) return false;
        if (node.type.name === 'table') {
            writable = isWritableTable(node);
            return false;
        }
        return !node.isTextblock;
    });
    return writable;
}

/**
 * The cell's paragraph with each `|` of its code, written as it is, escaped.
 * The rest of the text gets its `\|` from the serializer's own escape
 * (`escapeExtraCharacters`); a link's address from the link writer
 * (`markdown-link.ts`), after the address's own escapes.
 */
function withRawPipesEscaped(paragraph: ProseMirrorNode): ProseMirrorNode {
    let changed = false;
    const children: ProseMirrorNode[] = [];
    paragraph.forEach((child) => {
        if (!child.isText || !hasMark(child, 'code') || !child.text?.includes('|')) {
            children.push(child);
            return;
        }
        changed = true;
        children.push(paragraph.type.schema.text(child.text.replace(/\|/g, '\\|'), child.marks));
    });
    return changed ? paragraph.copy(Fragment.fromArray(children)) : paragraph;
}

const DELIMITERS: Record<string, string> = { left: ':---', center: ':---:', right: '---:' };

/**
 * The table as GFM, its lines joined by `\n`. Written on a state of its own
 * (same nodes and marks): the rows are then placed line by line, so a table
 * in a list or a quote gets the container's markers.
 */
function writeTable(state: TableSerializerState, table: ProseMirrorNode): string {
    const StateClass = state.constructor as TableSerializerStateClass;
    const cells = new StateClass(state.nodes, state.marks, {
        ...state.options,
        escapeExtraCharacters: /\|/g,
    });
    // Read by the text writers: a cell's text never starts a line.
    cells.inTable = true;
    table.forEach((row, _offset, rowIndex) => {
        cells.write('| ');
        row.forEach((cell, _cellOffset, cellIndex) => {
            if (cellIndex > 0) cells.write(' | ');
            const paragraph = cell.firstChild;
            if (paragraph && paragraph.childCount > 0) {
                // Not a block start: a `#`, `-` or `1.` leading a cell is text.
                cells.renderInline(withRawPipesEscaped(paragraph), false);
            }
        });
        cells.write(' |');
        cells.ensureNewLine();
        if (rowIndex === 0) {
            const delimiters: string[] = [];
            row.forEach((cell) => delimiters.push(DELIMITERS[String(cell.attrs.align)] ?? '---'));
            cells.write(`| ${delimiters.join(' | ')} |`);
            cells.ensureNewLine();
        }
    });
    return cells.out.replace(/\n$/, '');
}

/**
 * Tables already compared with their source. The value is read back on every
 * keystroke, but an edit elsewhere leaves a table as it was: it is not parsed
 * again.
 */
const comparedTables = new Map<string, boolean>();
const COMPARED_TABLES_MAX = 64;

function rendersAsSource(source: string, written: string): boolean {
    if (source === written) return true;
    const key = `${source}\u0000${written}`;
    let same = comparedTables.get(key);
    if (same === undefined) {
        same = rendersTheSame(source, written, 'document');
        if (comparedTables.size >= COMPARED_TABLES_MAX) comparedTables.clear();
        comparedTables.set(key, same);
    }
    return same;
}

/** `markdown-it` instances that already record their tables' source. */
const recordingSource = new WeakSet<object>();

/**
 * The lines `from` to `to` of a table as `markdown-it` reads them in its list
 * item or quote: each line from the end of the container's markers, so with
 * the table's own indent (up to three spaces) but none of the list item's.
 */
function tableSource(state: MarkdownItBlockState, from: number, to: number): string {
    const lines: string[] = [];
    for (let line = from; line < to; line += 1) {
        const start = state.bMarks[line];
        const text = start + state.tShift[line];
        const indent = Math.max(0, state.sCount[line] - state.blkIndent);
        // The table's own indent as typed when it is spaces; as spaces when a
        // tab holds it (that tab may also hold some of the list item's indent).
        const before = state.src.slice(start, text);
        const own = /^ *$/.test(before) ? before.slice(before.length - indent) : ' '.repeat(indent);
        lines.push(own + state.src.slice(text, state.eMarks[line]));
    }
    return lines.join('\n');
}

/**
 * Each table's source (`tableSource`), as an attribute `markdown-it` writes on
 * the `<table>` (read back into the node's `markdownSource`). Recorded by the
 * table rule itself: only while a list item or a quote is read does the block
 * state say where the table's lines begin in it.
 */
function recordTableSource(md: MarkdownIt): void {
    if (recordingSource.has(md)) return;
    recordingSource.add(md);
    const table = md.block.ruler.__rules__.find((rule) => rule.name === 'table');
    // Without it, every table is written in the editor's form.
    if (!table) return;
    const readTable = table.fn;
    md.block.ruler.at(
        'table',
        (state, startLine, endLine, silent) => {
            const first = state.tokens.length;
            if (!readTable(state, startLine, endLine, silent)) return false;
            const token = state.tokens[first];
            if (!silent && token?.type === 'table_open' && token.map) {
                token.attrSet(SOURCE_ATTRIBUTE, tableSource(state, token.map[0], token.map[1]));
            }
            return true;
        },
        { alt: table.alt },
    );
}

const MarkdownTable = Table.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            // The table's Markdown as read; never rendered.
            markdownSource: {
                default: null,
                parseHTML: (element: HTMLElement) => element.getAttribute(SOURCE_ATTRIBUTE),
                renderHTML: () => ({}),
            },
        };
    },
    addStorage() {
        return {
            ...this.parent?.(),
            markdown: {
                serialize(state: TableSerializerState, node: ProseMirrorNode) {
                    const written = writeTable(state, node);
                    const source: unknown = node.attrs.markdownSource;
                    const markdown =
                        typeof source === 'string' && source && rendersAsSource(source, written)
                            ? source
                            : written;
                    markdown.split('\n').forEach((line, index) => {
                        if (index > 0) state.ensureNewLine();
                        state.write(line);
                    });
                    state.closeBlock(node);
                },
                parse: { setup: recordTableSource },
            },
        };
    },
    addProseMirrorPlugins() {
        return [
            ...(this.parent?.() ?? []),
            new Plugin({
                key: new PluginKey('markdownWritableTables'),
                filterTransaction: (tr) => !tr.docChanged || everyTableWritable(tr.doc),
            }),
        ];
    },
});

/** One paragraph per cell: a GFM cell is one line of inline Markdown. */
const MarkdownTableHeader = TableHeader.extend({ content: 'paragraph' });
const MarkdownTableCell = TableCell.extend({ content: 'paragraph' });

/** The table extensions of the `document` variant. */
export const markdownTableExtensions = [
    MarkdownTable.configure({ resizable: false, allowTableNodeSelection: false }),
    TableRow,
    MarkdownTableHeader,
    MarkdownTableCell,
];
