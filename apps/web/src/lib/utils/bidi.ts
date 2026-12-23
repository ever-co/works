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
