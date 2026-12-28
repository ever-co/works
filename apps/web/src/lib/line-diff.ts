export type LineChange = 'same' | 'removed' | 'added';

export interface DiffLine {
    change: LineChange;
    text: string;
}

/** A run of unchanged lines that is only counted, or one line that is shown. */
export type DiffRow = { kind: 'line'; line: DiffLine } | { kind: 'fold'; lines: number };

/** Above this many comparisons the changed part is shown as one block out, one block in. */
const MAX_COMPARISONS = 4_000_000;

/** What has to change, line by line, to get from `before` to `after`. */
export function diffLines(before: string, after: string): DiffLine[] {
    const old = before.split('\n');
    const now = after.split('\n');
    const shortest = Math.min(old.length, now.length);

    let start = 0;
    while (start < shortest && old[start] === now[start]) start += 1;
    let end = 0;
    const longestEnd = shortest - start;
    while (end < longestEnd && old.at(-1 - end) === now.at(-1 - end)) end += 1;

    const head = old.slice(0, start).map(asLine('same'));
    const tail = old.slice(old.length - end).map(asLine('same'));
    const removed = old.slice(start, old.length - end);
    const added = now.slice(start, now.length - end);
    return [...head, ...diffMiddle(removed, added), ...tail];
}

/** Keep `context` unchanged lines around each change and count the rest. */
export function foldUnchangedLines(lines: DiffLine[], context = 2): DiffRow[] {
    const shown = new Set<number>();
    lines.forEach((line, index) => {
        if (line.change === 'same') return;
        for (let near = index - context; near <= index + context; near += 1) shown.add(near);
    });

    const rows: DiffRow[] = [];
    lines.forEach((line, index) => {
        if (shown.has(index)) {
            rows.push({ kind: 'line', line });
            return;
        }
        const last = rows.at(-1);
        if (last?.kind === 'fold') {
            last.lines += 1;
            return;
        }
        rows.push({ kind: 'fold', lines: 1 });
    });
    return rows;
}

function asLine(change: LineChange) {
    return (text: string): DiffLine => ({ change, text });
}

function diffMiddle(removed: string[], added: string[]): DiffLine[] {
    if (removed.length * added.length > MAX_COMPARISONS) {
        return [...removed.map(asLine('removed')), ...added.map(asLine('added'))];
    }
    const common = commonLengths(removed, added);
    const lines: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < removed.length && j < added.length) {
        if (removed[i] === added[j]) {
            lines.push({ change: 'same', text: removed[i] });
            i += 1;
            j += 1;
        } else if (common[i + 1][j] >= common[i][j + 1]) {
            lines.push({ change: 'removed', text: removed[i] });
            i += 1;
        } else {
            lines.push({ change: 'added', text: added[j] });
            j += 1;
        }
    }
    const restRemoved = removed.slice(i).map(asLine('removed'));
    const restAdded = added.slice(j).map(asLine('added'));
    return [...lines, ...restRemoved, ...restAdded];
}

/** `common[i][j]`: how many lines the rests from `i` and from `j` have in common, in order. */
function commonLengths(removed: string[], added: string[]): Uint16Array[] {
    const common = Array.from(
        { length: removed.length + 1 },
        () => new Uint16Array(added.length + 1),
    );
    for (let i = removed.length - 1; i >= 0; i -= 1) {
        for (let j = added.length - 1; j >= 0; j -= 1) {
            const isSame = removed[i] === added[j];
            if (isSame) {
                common[i][j] = common[i + 1][j + 1] + 1;
            } else {
                common[i][j] = Math.max(common[i + 1][j], common[i][j + 1]);
            }
        }
    }
    return common;
}
