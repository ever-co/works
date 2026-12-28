/** Groups that hold no text of the document: tables of fonts and colours, pictures, page headers. */
const UNSEEN_GROUPS = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'listtable',
    'listoverridetable',
    'info',
    'pict',
    'object',
    'header',
    'headerl',
    'headerr',
    'headerf',
    'footer',
    'footerl',
    'footerr',
    'footerf',
    'generator',
    'themedata',
    'datastore',
    'xmlnstbl',
    'filetbl',
    'revtbl',
    'rsidtbl',
]);

const TEXT_OF_WORD: ReadonlyMap<string, string> = new Map([
    ['par', '\n\n'],
    ['sect', '\n\n'],
    ['page', '\n\n'],
    ['line', '\n'],
    ['row', '\n'],
    ['cell', ' | '],
    ['tab', '\t'],
    ['emdash', '\u2014'],
    ['endash', '\u2013'],
    ['lquote', '\u2018'],
    ['rquote', '\u2019'],
    ['ldblquote', '\u201c'],
    ['rdblquote', '\u201d'],
    ['bullet', '\u2022'],
    ['emspace', ' '],
    ['enspace', ' '],
]);

const TEXT_OF_SYMBOL: ReadonlyMap<string, string> = new Map([
    ['\\', '\\'],
    ['{', '{'],
    ['}', '}'],
    ['~', '\u00a0'],
    ['_', '-'],
    ['\n', '\n\n'],
    ['\r', '\n\n'],
]);

const NAME_OF_CODE_PAGE: ReadonlyMap<string, string> = new Map([
    ['932', 'shift_jis'],
    ['936', 'gbk'],
    ['950', 'big5'],
    ['10000', 'macintosh'],
    ['65001', 'utf-8'],
]);

/** A control word with its number, a byte of the code page, another symbol, a brace, or plain text. */
const TOKEN = /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^a-z'])|([{}])|([^\\{}\r\n]+)|[\r\n]+/gi;

/** Well over what a document keeps: the rest of the file is not read. */
const MAX_CHARACTERS = 2 * 1024 * 1024;

/** A few seconds of reading. A file of 200 MB that is mostly pictures has about three million. */
const MAX_TOKENS = 5_000_000;

/** More groups inside each other than any program writes. */
const MAX_DEPTH = 10_000;

interface Group {
    isUnseen: boolean;
    /** Characters that stand in for one \u character, for programs that can't read it. */
    replacements: number;
}

/** The text of an RTF file, a blank line between its paragraphs. */
export function readRtf(buffer: Buffer): string {
    const rtf = withoutBinaries(buffer.toString('latin1'));
    if (!rtf.startsWith('{\\rtf')) throw new Error('the file is no RTF document');
    const codePage = codePageOf(rtf);

    let text = '';
    let bytes: number[] = [];
    let toSkip = 0;
    let group: Group = { isUnseen: false, replacements: 1 };
    const outer: Group[] = [];

    const writeBytes = () => {
        if (bytes.length > 0) text += codePage.decode(Uint8Array.from(bytes));
        bytes = [];
    };
    const write = (part: string) => {
        writeBytes();
        if (!group.isUnseen) text += part;
    };

    let tokens = 0;
    for (const found of rtf.matchAll(TOKEN)) {
        if (text.length + bytes.length > MAX_CHARACTERS) break;
        tokens += 1;
        if (tokens > MAX_TOKENS) throw new Error('the file has too many parts to read');
        const [, word, number, byte, symbol, brace, plain] = found;
        if (brace !== undefined) toSkip = 0;
        if (brace === '{') {
            if (outer.length === MAX_DEPTH) throw new Error('the groups of the file never end');
            outer.push(group);
            group = { ...group };
        } else if (brace === '}') {
            writeBytes();
            group = outer.pop() ?? group;
        } else if (byte !== undefined) {
            if (toSkip > 0) toSkip -= 1;
            else if (!group.isUnseen) bytes.push(parseInt(byte, 16));
        } else if (symbol === '*') {
            group.isUnseen = true;
        } else if (symbol !== undefined) {
            write(TEXT_OF_SYMBOL.get(symbol) ?? '');
        } else if (plain !== undefined) {
            const shown = plain.slice(toSkip, toSkip + MAX_CHARACTERS);
            toSkip = Math.max(0, toSkip - plain.length);
            if (!group.isUnseen) for (const char of shown) bytes.push(char.charCodeAt(0));
        } else if (word === 'u' && number !== undefined) {
            write(unicodeOf(Number(number)));
            toSkip = group.replacements;
        } else if (word === 'uc') {
            group.replacements = Number(number ?? 1);
        } else if (word !== undefined) {
            if (UNSEEN_GROUPS.has(word)) group.isUnseen = true;
            const written = TEXT_OF_WORD.get(word);
            if (written) write(written);
        }
    }
    writeBytes();
    return text
        .replaceAll('\0', '')
        .replace(/(?<! ) +$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** RTF writes a character above 32767 as a negative number, and one outside the first plane as two. */
function unicodeOf(code: number): string {
    return String.fromCharCode(code < 0 ? code + 65536 : code);
}

/** `\bin` is followed by that many raw bytes, which may look like anything. `\\bin` is text. */
function withoutBinaries(rtf: string): string {
    const start = /\\(?:\\|bin(\d+) ?)/g;
    let kept = '';
    let position = 0;
    for (let found = start.exec(rtf); found; found = start.exec(rtf)) {
        const isBackslash = found[1] === undefined;
        if (isBackslash) continue;
        kept += rtf.slice(position, found.index);
        position = start.lastIndex + Number(found[1]);
        start.lastIndex = position;
    }
    return kept + rtf.slice(position);
}

function codePageOf(rtf: string): TextDecoder {
    const codePage = /\\ansicpg(\d+)/.exec(rtf)?.[1] ?? '1252';
    try {
        return new TextDecoder(NAME_OF_CODE_PAGE.get(codePage) ?? `windows-${codePage}`);
    } catch {
        return new TextDecoder('windows-1252');
    }
}
