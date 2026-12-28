import type { DocumentPart } from './document-parts';
import { readXml, type XmlAttributes } from './xml-events';

/** A knowledge document holds 1 MiB of text, so nothing after this could be kept. */
const MAX_CHARACTERS = 2 * 1024 * 1024;

const MAX_ROWS = 10_000;
const MAX_COLUMNS = 1_000;

/** What a reader of the document does not see: deleted text, comments, speaker notes, controls. */
const UNSEEN = new Set([
    'text:tracked-changes',
    'table:tracked-changes',
    'office:annotation',
    'presentation:notes',
    'office:forms',
]);

interface Cell {
    readonly text: string;
    readonly times: number;
}

interface Table {
    readonly rows: string[][];
    rowCount: number;
    row: Cell[];
    rowTimes: number;
    cellText: string[];
    cellTimes: number;
}

/** The text of `content.xml`, the same in a text document, a spreadsheet and a presentation. */
export function readOpenDocument(contentXml: string): DocumentPart[] {
    const reader = new OpenDocumentReader();
    readXml(contentXml, reader);
    return reader.parts;
}

class OpenDocumentReader {
    readonly parts: DocumentPart[] = [];

    private characters = 0;
    private unseen = 0;
    private isSpreadsheet = false;
    private slides = 0;
    private listDepth = 0;
    /** A text box stands inside the paragraph it is anchored to, so paragraphs nest. */
    private readonly paragraphs: string[] = [];
    private readonly headingLevels: number[] = [];
    private readonly tables: Table[] = [];

    open(name: string, attributes: XmlAttributes): void {
        if (UNSEEN.has(name)) this.unseen += 1;
        if (this.unseen > 0) return;

        switch (name) {
            case 'office:spreadsheet':
                this.isSpreadsheet = true;
                return;
            case 'draw:page':
                this.slides += 1;
                this.add({ kind: 'heading', level: 2, text: `Slide ${this.slides}` });
                return;
            case 'text:list':
                this.listDepth += 1;
                return;
            case 'text:h':
                this.headingLevels.push(countOf(attributes['text:outline-level']));
                this.paragraphs.push('');
                return;
            case 'text:p':
                this.paragraphs.push('');
                return;
            case 'text:s':
                this.write(' ');
                return;
            case 'text:tab':
                this.write('\t');
                return;
            case 'text:line-break':
                this.write('\n');
                return;
            default:
                this.openTable(name, attributes);
        }
    }

    text(text: string): void {
        if (this.unseen > 0) return;
        // A line break in the file is only its layout; the text has its own element for one.
        this.write(text.replace(/\s+/g, ' '));
    }

    close(name: string): void {
        if (this.unseen > 0) {
            if (UNSEEN.has(name)) this.unseen -= 1;
            return;
        }
        if (name === 'text:list') this.listDepth -= 1;
        if (name === 'text:h') this.closeHeading();
        if (name === 'text:p') this.closeParagraph();
        this.closeTable(name);
    }

    private write(text: string): void {
        const last = this.paragraphs.length - 1;
        if (last >= 0) this.paragraphs[last] += text;
    }

    private closeHeading(): void {
        const text = (this.paragraphs.pop() ?? '').trim();
        const level = this.headingLevels.pop() ?? 1;
        if (!text) return;
        const table = this.tables.at(-1);
        if (table) table.cellText.push(text);
        else this.add({ kind: 'heading', level, text });
    }

    private closeParagraph(): void {
        const text = (this.paragraphs.pop() ?? '').trim();
        if (!text) return;
        const table = this.tables.at(-1);
        if (table) {
            table.cellText.push(text);
            return;
        }
        if (this.listDepth > 0) this.add({ kind: 'item', depth: this.listDepth, text });
        else this.add({ kind: 'paragraph', text });
    }

    private openTable(name: string, attributes: XmlAttributes): void {
        if (name === 'table:table') {
            if (this.isSpreadsheet) {
                const sheet = attributes['table:name'] || 'Sheet';
                this.add({ kind: 'heading', level: 2, text: sheet });
            }
            this.tables.push(newTable());
            return;
        }
        const table = this.tables.at(-1);
        if (!table) return;
        if (name === 'table:table-row') {
            table.row = [];
            table.rowTimes = countOf(attributes['table:number-rows-repeated']);
        }
        if (name === 'table:table-cell' || name === 'table:covered-table-cell') {
            table.cellText = [];
            table.cellTimes = countOf(attributes['table:number-columns-repeated']);
        }
    }

    private closeTable(name: string): void {
        const table = this.tables.at(-1);
        if (!table) return;
        if (name === 'table:table-cell' || name === 'table:covered-table-cell') {
            table.row.push({ text: table.cellText.join(' '), times: table.cellTimes });
            table.cellText = [];
        }
        if (name === 'table:table-row') this.closeRow(table);
        if (name === 'table:table') {
            this.tables.pop();
            if (table.rowCount > 0) {
                this.parts.push({ kind: 'table', rows: table.rows, rowCount: table.rowCount });
            }
        }
    }

    private closeRow(table: Table): void {
        const cells = this.spread(table.row);
        if (cells.length === 0) return;
        table.rowCount += table.rowTimes;
        const size = cells.reduce((sum, cell) => sum + cell.length + 1, 0);
        for (let times = 0; times < table.rowTimes; times += 1) {
            const isFull = table.rows.length >= MAX_ROWS || this.characters > MAX_CHARACTERS;
            if (isFull) return;
            table.rows.push(cells);
            this.characters += size;
        }
    }

    /** A sheet repeats its last empty cell up to the edge, so those are left out. */
    private spread(row: readonly Cell[]): string[] {
        let filled = row.length;
        while (filled > 0 && row[filled - 1].text === '') filled -= 1;
        const cells: string[] = [];
        let size = 0;
        for (const { text, times } of row.slice(0, filled)) {
            for (let time = 0; time < times; time += 1) {
                const isFull = cells.length >= MAX_COLUMNS || size > MAX_CHARACTERS;
                if (isFull) return cells;
                cells.push(text);
                size += text.length;
            }
        }
        return cells;
    }

    private add(part: Exclude<DocumentPart, { kind: 'table' }>): void {
        if (this.characters > MAX_CHARACTERS) return;
        this.characters += part.text.length;
        this.parts.push(part);
    }
}

function newTable(): Table {
    return { rows: [], rowCount: 0, row: [], rowTimes: 1, cellText: [], cellTimes: 1 };
}

/** A repetition or a heading level: a whole number from 1 on. */
function countOf(value: string | undefined): number {
    const count = Number.parseInt(value ?? '', 10);
    return count > 0 ? count : 1;
}
