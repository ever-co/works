/** The attributes of an XML element, by their full name (`text:outline-level`). */
export type XmlAttributes = Readonly<Record<string, string>>;

export interface XmlListener {
    open?(name: string, attributes: XmlAttributes): void;
    text?(text: string): void;
    close?(name: string): void;
}

const NAMED_CHARACTERS: ReadonlyMap<string, string> = new Map([
    ['lt', '<'],
    ['gt', '>'],
    ['quot', '"'],
    ['apos', "'"],
    ['amp', '&'],
]);

/**
 * Walks once through an XML text. A document type is skipped, so no entity it
 * declares is ever read: not from another file, not from an address, and none
 * that grows out of itself.
 */
export function readXml(xml: string, listener: XmlListener): void {
    let position = 0;
    while (position < xml.length) {
        const markup = xml.indexOf('<', position);
        const end = markup < 0 ? xml.length : markup;
        if (end > position) listener.text?.(decodeCharacters(xml.slice(position, end)));
        if (markup < 0) return;
        position = readMarkup(xml, markup, listener);
    }
}

/** Reads what begins at `start` with a `<`, and answers where it ends. */
function readMarkup(xml: string, start: number, listener: XmlListener): number {
    if (xml.startsWith('<!--', start)) return after(xml, '-->', start);
    if (xml.startsWith('<?', start)) return after(xml, '?>', start);
    if (xml.startsWith('<![CDATA[', start)) {
        const end = after(xml, ']]>', start);
        listener.text?.(xml.slice(start + '<![CDATA['.length, end - ']]>'.length));
        return end;
    }
    if (xml.startsWith('<!', start)) return afterDocumentType(xml, start);

    const end = endOfTag(xml, start);
    readTag(xml.slice(start + 1, end), listener);
    return end + 1;
}

function readTag(tag: string, listener: XmlListener): void {
    if (tag.startsWith('/')) {
        listener.close?.(tag.slice(1).trim());
        return;
    }
    const name = /^[^\s/]+/.exec(tag)?.[0];
    if (!name) return;
    listener.open?.(name, readAttributes(tag.slice(name.length)));
    if (tag.endsWith('/')) listener.close?.(name);
}

function after(xml: string, ending: string, start: number): number {
    const at = xml.indexOf(ending, start);
    if (at < 0) return xml.length;
    return at + ending.length;
}

/** Its own declarations stand between square brackets. */
function afterDocumentType(xml: string, start: number): number {
    const end = after(xml, '>', start);
    const hasDeclarations = xml.slice(start, end).includes('[');
    if (!hasDeclarations) return end;
    return after(xml, '>', after(xml, ']', start));
}

/** The `>` of a tag. A quoted value may hold one as well. */
function endOfTag(xml: string, start: number): number {
    let quote = '';
    for (let at = start + 1; at < xml.length; at += 1) {
        const character = xml[at];
        if (quote) {
            if (character === quote) quote = '';
        } else if (character === '"' || character === "'") {
            quote = character;
        } else if (character === '>') {
            return at;
        }
    }
    return xml.length;
}

function readAttributes(text: string): XmlAttributes {
    const attributes: Record<string, string> = Object.create(null);
    let position = 0;
    for (;;) {
        const equals = text.indexOf('=', position);
        if (equals < 0) return attributes;
        let opening = equals + 1;
        while (text[opening] === ' ') opening += 1;
        const quote = text[opening];
        if (quote !== '"' && quote !== "'") return attributes;
        const closing = text.indexOf(quote, opening + 1);
        if (closing < 0) return attributes;
        const name = text.slice(position, equals).trim();
        attributes[name] = decodeCharacters(text.slice(opening + 1, closing));
        position = closing + 1;
    }
}

/** An unknown entity stays as it is written. */
function decodeCharacters(text: string): string {
    if (!text.includes('&')) return text;
    return text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{1,31});/gi, (written, name: string) => {
        if (!name.startsWith('#')) return NAMED_CHARACTERS.get(name) ?? written;
        const isHex = name[1].toLowerCase() === 'x';
        const code = isHex ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        const isCharacter = code > 0 && code <= 0x10ffff;
        return isCharacter ? String.fromCodePoint(code) : written;
    });
}
