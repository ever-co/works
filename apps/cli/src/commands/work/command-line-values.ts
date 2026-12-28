import type { OptionProblem } from '../../utils/script-command';

/** For an option that can be given more than once. */
export function collectOption(value: string, previous: string[] = []): string[] {
    return [...previous, value];
}

export function splitList(text: string): string[] {
    return text
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
}

export interface NamedText {
    name: string;
    text: string;
}

/** Reads `name=value`, where the value can hold more equals signs. */
export function readPairs(
    option: string,
    pairs: string[] = [],
): { pairs: NamedText[]; problems: OptionProblem[] } {
    const read: NamedText[] = [];
    const problems: OptionProblem[] = [];
    for (const pair of pairs) {
        const separator = pair.indexOf('=');
        if (separator < 1) {
            problems.push({ option, message: `Write "${pair}" as <name>=<value>` });
            continue;
        }
        const name = pair.slice(0, separator).trim();
        const text = pair.slice(separator + 1).trim();
        read.push({ name, text });
    }
    return { pairs: read, problems };
}
