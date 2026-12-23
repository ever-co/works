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

/** `+{count}`, `−{removed}`, `↑{count}`, `~10` and the `+#` of a plural form. */
const SIGNED_NUMBER = /[+−↑↓](?=\{\w+\}|#)|~(?=\d|\{\w+\})/gu;

/** `-1` and `-y`. Behind a Hebrew letter the hyphen belongs to that word: `ב-Work`. */
const HYPHEN_FIRST = /(?<=^|[\s("'`«])-(?:\d+|[A-Za-z])(?![\w-])/gu;

/** `@{username}` behind the tag that sets it off. */
const NAME_BEHIND_A_TAG = /(?<=<\w+>)@\{\w+\}/gu;

/**
 * `#{number}` and `$100`: a number keeps such a sign in Hebrew text, in Arabic text it does not. The
 * Arabic comma is no letter for the browser, the semicolon and the question mark count as letters.
 */
const NUMBER_WITH_A_LABEL = /[#$](?=\d|\{\w+(?:, number)?\})/gu;
const ENDS_IN_ARABIC = /(?=[\p{L}\u061b\u061f])[\u0600-\u06ff][^\p{L}\u200e\u200f]*$/u;

/** `data/`, `repo*` and `ac_*` at the end of a word. Between two words a slash keeps its place. */
const SIGN_LAST =
    /(?<![\w/*{}.@~-])[A-Za-z_][\w.-]*[/*](?![\u0590-\u06ff])(?=[^\p{L}\p{N}{\u200e]*(?:[\u0590-\u06ff\u200f]|$))/gu;

/** `0 9 * * *`: the browser shows the five fields of a schedule in the opposite order. */
const SCHEDULE =
    /(?<![\u200e\u2066])(?<!\S)(?=[\d*/, -]*\*)[\d*][\d*/,-]*(?: [\d*/,-]+){4}(?!\S)/gu;

const LAST_READABLE = /[\p{L}\p{N}}\u200e\u200f](?=[^\p{L}\p{N}}\u200e\u200f]*$)/u;
const RIGHT_TO_LEFT = /[\u0590-\u06ff\u200f]/;
const TAG = /<\/?\w+>/g;

/** Behind a Latin word a sign keeps its place (`git --short`), behind right-to-left text it moves. */
function followsRightToLeft(before: string): boolean {
    const startsPluralForm = before.endsWith('{');
    if (startsPluralForm) return true;
    const last = before.replace(TAG, '').match(LAST_READABLE)?.[0];
    return last === undefined || RIGHT_TO_LEFT.test(last);
}

/** The signs of `text` that change their side on a page from right to left. */
export function movingSigns(text: string): string[] {
    const words = [...text.matchAll(SIGN_FIRST)].filter((match) => /\w/.test(match[0]));
    const signs = [SIGNED_NUMBER, HYPHEN_FIRST, NAME_BEHIND_A_TAG].flatMap((form) => [
        ...text.matchAll(form),
    ]);
    const behindRightToLeft = [...words, ...signs].filter((match) =>
        followsRightToLeft(text.slice(0, match.index)),
    );
    const behindArabic = [...text.matchAll(NUMBER_WITH_A_LABEL)].filter((match) =>
        ENDS_IN_ARABIC.test(text.slice(0, match.index)),
    );
    const anywhere = [...text.matchAll(SIGN_LAST), ...text.matchAll(SCHEDULE)];
    return [...behindRightToLeft, ...behindArabic, ...anywhere].map((match) => match[0]);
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

/**
 * Two left-to-right words with only a comma, a colon or a full stop between them become one block, and
 * so do such a word and the number behind it: `+5 −2 · 3 files` shows "files" on the far side of `+5`,
 * `.csv, .xls` begins with its last word. The mark U+200F in between keeps them apart.
 */
const BETWEEN = String.raw`[^\w{}\u200e\u200f\u0590-\u060b\u060d-\u06ff+−↑↓]`;
const JOINS_THE_NEXT = new RegExp(
    String.raw`(?:(?<=[\w}*/.])\u200e|[+−↑↓]\{\w+\})${BETWEEN}+(?:\w|\{\w)+`,
    'gu',
);
const JOINS_THE_PREVIOUS = new RegExp(
    String.raw`(?:\w|\{\w+\}|\u200e)${BETWEEN}*[\s("'«]\u200e(?:\w|\{\w)*`,
    'gu',
);

/** The places of `text` where a left-to-right word is not kept apart from the one next to it. */
export function joinedWords(text: string): string[] {
    const found = [...text.matchAll(JOINS_THE_NEXT), ...text.matchAll(JOINS_THE_PREVIOUS)];
    return found.map((match) => match[0]);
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
