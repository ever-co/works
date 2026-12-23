/**
 * An Arabic or Hebrew sentence runs from right to left, a path, a flag or a number with a sign does
 * not. The browser moves a sign at the edge of such a value to its other end: `/srv/garden` shows
 * its slash behind, `+5` its plus. No element can carry the direction inside a sentence, so the text
 * does: the invisible mark U+200E in front of the value, and behind it when it may end with a sign.
 */
const MARK = '\u200e';

/** `--manage`, `~/code/app`, `/dev/kvm`, `.env` and `@kb`, as a word of the sentence. */
const SIGN_FIRST =
    /(?<=^|[\s("'`«\u0590-\u06ff]|[\u0590-\u06ff]-)(?:--|~\/|\.{0,2}\/|[.@*]|[$#](?=[A-Za-z_]))(?:[\w./@*-]|\{\w+\})*(?<=[\w*}/])/gu;

/** `+{count}`, `−{removed}`, `↑{count}` and the `+#` of a plural form. */
const SIGNED_NUMBER = /[+−↑↓](?=\{\w+\}|#)/gu;

const LAST_READABLE = /[\p{L}\p{N}}\u200e\u200f](?=[^\p{L}\p{N}}\u200e\u200f]*$)/u;
const RIGHT_TO_LEFT = /[\u0590-\u06ff\u200f]/;

/** Behind a Latin word a sign keeps its place (`git --short`), behind right-to-left text it moves. */
function followsRightToLeft(before: string): boolean {
    const startsPluralForm = before.endsWith('{');
    if (startsPluralForm) return true;
    const last = before.match(LAST_READABLE)?.[0];
    return last === undefined || RIGHT_TO_LEFT.test(last);
}

/** The signs of `text` that change their side on a page from right to left. */
export function movingSigns(text: string): string[] {
    const words = [...text.matchAll(SIGN_FIRST)].filter((match) => /\w/.test(match[0]));
    const numbers = [...text.matchAll(SIGNED_NUMBER)];
    return [...words, ...numbers]
        .filter((match) => followsRightToLeft(text.slice(0, match.index)))
        .map((match) => match[0]);
}

/** The places where one of the `names` is inserted without a mark on both sides of its word. */
export function unmarkedValues(text: string, names: readonly string[]): string[] {
    const inserted = new RegExp(`[\\w./~-]*\\{(?:${names.join('|')})\\}[\\w./~-]*`, 'g');
    return [...text.matchAll(inserted)]
        .filter((match) => {
            const before = text[match.index - 1];
            const after = text[match.index + match[0].length];
            return before !== MARK || after !== MARK;
        })
        .map((match) => match[0]);
}

export interface Sentence {
    key: string;
    text: string;
}

/** Every text under `node`, with its path in the bundle. */
export function sentences(node: object, path = ''): Sentence[] {
    return Object.entries(node).flatMap(([name, value]) => {
        const key = path === '' ? name : `${path}.${name}`;
        if (typeof value === 'string') return [{ key, text: value }];
        return sentences(value, key);
    });
}
