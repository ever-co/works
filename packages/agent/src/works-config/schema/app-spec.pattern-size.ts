/**
 * How large a `validate.pattern` is once RE2 has written out its repeats:
 * `[0-9a-f]{64}` becomes 64 steps, and a repeat inside a repeat multiplies.
 */

/**
 * The largest pattern a value is checked with. `^[0-9a-f]{64}$`, the largest one
 * of the App Blueprints, has 66 steps.
 */
export const APP_SPEC_PATTERN_MAX_SIZE = 10_000;

const TOKENS =
    /\\Q[\s\S]*?(?:\\E|$)|\\[pPx]\{[^}]*\}?|\\[\s\S]|\[\^?\]?(?:\\[\s\S]|[^\]\\])*\]?|\{\d+(?:,\d*)?\}\??|[*+?]\??|\(\?[a-zA-Z-]*\)|\((?:\?(?:P?<\w+>|[a-zA-Z-]*:))?|[\s\S]/g;
const COUNTED_REPEAT = /^\{(\d+)(,?)(\d*)\}/;
const FLAGS_ONLY = /^\(\?[a-zA-Z-]*\)$/;
const QUOTED_MARKS = /^\\Q|\\E$/g;

/** One open group: the steps before its last piece, and those of the piece a repeat applies to. */
interface OpenGroup {
    before: number;
    last: number;
}

/** The number of steps of a pattern, counted from its text before the engine writes it out. */
export function appSpecPatternSize(pattern: string): number {
    const groups: OpenGroup[] = [{ before: 0, last: 0 }];
    for (const [token] of pattern.matchAll(TOKENS)) {
        readToken(groups, token);
    }
    while (groups.length > 1) closeGroup(groups);
    return sizeOf(groups[0]);
}

/** Whether a value can be checked with this pattern. */
export function isAppSpecPatternTooLarge(pattern: string): boolean {
    return appSpecPatternSize(pattern) > APP_SPEC_PATTERN_MAX_SIZE;
}

function readToken(groups: OpenGroup[], token: string): void {
    const group = groups[groups.length - 1];
    if (FLAGS_ONLY.test(token)) return;
    if (token === ')') {
        closeGroup(groups);
        return;
    }
    if (token.startsWith('(')) {
        groups.push({ before: 0, last: 0 });
        return;
    }
    const isRepeat = /^[*+?]/.test(token) || COUNTED_REPEAT.test(token);
    if (isRepeat) {
        group.last = repeatedSize(group.last, token);
        return;
    }
    if (token.startsWith('\\Q')) {
        addQuotedText(group, token.replace(QUOTED_MARKS, ''));
        return;
    }
    addPiece(group, 1);
}

/** Every character is a piece, so a repeat after the quote applies to the last one. An empty quote adds none. */
function addQuotedText(group: OpenGroup, text: string): void {
    for (let index = 0; index < text.length; index += 1) addPiece(group, 1);
}

function addPiece(group: OpenGroup, size: number): void {
    group.before += group.last;
    group.last = size;
}

/** A closed group is one piece of the group around it, plus the two ends of a capture. */
function closeGroup(groups: OpenGroup[]): void {
    if (groups.length === 1) return;
    const closed = groups.pop();
    addPiece(groups[groups.length - 1], Math.max(sizeOf(closed), 1) + 2);
}

function sizeOf(group: OpenGroup): number {
    return group.before + group.last;
}

function repeatedSize(size: number, token: string): number {
    const counted = COUNTED_REPEAT.exec(token);
    if (counted === null) return size + 1;
    const [, from, comma, to] = counted;
    const least = Number(from);
    const isOpen = comma !== '' && to === '';
    if (isOpen) return atMostSafe(Math.max(least, 1) * size + 1);
    const most = to === '' ? least : Number(to);
    const optional = Math.max(most - least, 0);
    return atMostSafe(least * size + optional * (size + 1));
}

function atMostSafe(size: number): number {
    return Math.min(size, Number.MAX_SAFE_INTEGER);
}
