/** U+2066 LEFT-TO-RIGHT ISOLATE and U+2069 POP DIRECTIONAL ISOLATE. */
const LEFT_TO_RIGHT_ISOLATE = '\u2066';
const POP_DIRECTIONAL_ISOLATE = '\u2069';

/**
 * Keeps a value built from numbers ("04 / 2031", "1.2 GB / 4 GB") in reading
 * order wherever it lands, a translated sentence included: on a right-to-left
 * page the bidi algorithm otherwise lays its two halves out right to left. In
 * markup, `<bdi dir="ltr">` does the same.
 */
export function isolateLeftToRight(value: string): string {
    return `${LEFT_TO_RIGHT_ISOLATE}${value}${POP_DIRECTIONAL_ISOLATE}`;
}

const RIGHT_TO_LEFT_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const LEFT_TO_RIGHT_LETTER = /(?![\p{Script=Arabic}\p{Script=Hebrew}])\p{L}/u;

/**
 * The direction of a text where names from the data and translated texts share
 * one place, such as the options of a list. A translated Arabic text may start
 * with "Work", and `dir="auto"` would then lay it out from the left. A text in
 * both kinds of letters, or in none, keeps the direction of the page.
 */
export function directionOfText(text: string): 'ltr' | 'rtl' | undefined {
    const readsFromTheRight = RIGHT_TO_LEFT_LETTER.test(text);
    const readsFromTheLeft = LEFT_TO_RIGHT_LETTER.test(text);

    if (readsFromTheRight === readsFromTheLeft) return undefined;

    return readsFromTheRight ? 'rtl' : 'ltr';
}
