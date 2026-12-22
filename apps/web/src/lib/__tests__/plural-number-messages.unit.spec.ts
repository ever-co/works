import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

/**
 * A plural branch that writes a fixed number shows that number for every count its category
 * covers. French "one" also covers 0 and Russian "one" also covers 21, so a branch written
 * `one {1 fichier}` turns an empty list into "1 fichier". Such a branch uses `#` instead.
 */

interface PluralBranch {
    category: string;
    ownText: string;
}

const PLURAL_START = /\{\s*\w+\s*,\s*plural\s*,/g;
// Whole numbers up to 1000 and a few fractions reach every category but one: French, Spanish,
// Italian and Portuguese keep "many" for whole millions.
const SAMPLE_COUNTS = [
    ...Array.from({ length: 1001 }, (_, count) => count),
    0.5,
    1.5,
    2.5,
    1_000_000,
    2_000_000,
];

/** The text a branch writes itself, without the arguments nested in it. */
function ownTextOf(content: string): string {
    let depth = 0;
    let text = '';
    for (const character of content) {
        if (character === '{') {
            depth += 1;
        } else if (character === '}') {
            depth -= 1;
        } else if (depth === 0) {
            text += character;
        }
    }
    return text;
}

/** Index just past the `}` that closes the `{` at `open`. */
function closingIndex(message: string, open: number): number {
    let depth = 0;
    for (let index = open; index < message.length; index += 1) {
        if (message[index] === '{') {
            depth += 1;
        } else if (message[index] === '}') {
            depth -= 1;
            if (depth === 0) {
                return index + 1;
            }
        }
    }
    throw new Error(`Unbalanced braces in: ${message}`);
}

function branchesAfter(message: string, start: number): PluralBranch[] {
    const branches: PluralBranch[] = [];
    const rest = message.slice(start).replace(/^\s*offset:\d+/, '');
    let index = message.length - rest.length;
    while (index < message.length) {
        const keyMatch = /^\s*([^\s{}]+)\s*\{/.exec(message.slice(index));
        if (!keyMatch) {
            break;
        }
        const open = index + keyMatch[0].length - 1;
        const close = closingIndex(message, open);
        branches.push({
            category: keyMatch[1],
            ownText: ownTextOf(message.slice(open + 1, close - 1)),
        });
        index = close;
    }
    return branches;
}

function pluralBranchesOf(message: string): PluralBranch[] {
    const starts = [...message.matchAll(PLURAL_START)];
    return starts.flatMap((match) => branchesAfter(message, match.index + match[0].length));
}

function leavesOf(node: unknown, path = ''): Array<[string, string]> {
    if (typeof node === 'string') {
        return [[path, node]];
    }
    if (!node || typeof node !== 'object') {
        return [];
    }
    return Object.entries(node).flatMap(([key, value]) => {
        const childPath = path ? `${path}.${key}` : key;
        return leavesOf(value, childPath);
    });
}

function countsIn(locale: string, category: string): number[] {
    const rules = new Intl.PluralRules(locale);
    return SAMPLE_COUNTS.filter((count) => rules.select(count) === category);
}

function sharedBranchesWithFixedNumber(locale: string): string[] {
    const faults: string[] = [];
    for (const [key, message] of leavesOf(readLocaleBundle(locale))) {
        for (const branch of pluralBranchesOf(message)) {
            const isExactBranch = branch.category.startsWith('=');
            const writesNumber = /\d/.test(branch.ownText);
            if (isExactBranch || !writesNumber) {
                continue;
            }
            const sharedWithOtherCounts = countsIn(locale, branch.category).length > 1;
            if (sharedWithOtherCounts) {
                faults.push(`${key} ${branch.category} {${branch.ownText.trim()}}`);
            }
        }
    }
    return faults;
}

describe('plural messages', () => {
    it.each(localeNames())(
        'in %s write no fixed number in a branch that also covers other counts',
        (locale) => {
            expect(sharedBranchesWithFixedNumber(locale)).toEqual([]);
        },
    );

    it.each([
        ['fr', 0, '0 fichier'],
        ['pt', 0, '0 arquivo'],
        ['hi', 0, '0 फ़ाइल'],
        ['ru', 21, '21 файл'],
        ['uk', 21, '21 файл'],
        ['ru', 1, '1 файл'],
        ['he', 1, 'קובץ 1'],
    ])('counts the files of a task in %s: %i reads %s', (locale, count, expected) => {
        const t = createTranslator({
            locale,
            messages: localeMessages(locale),
            namespace: 'dashboard.tasksPage.detail',
        });

        expect(t('fileCount', { count })).toBe(expected);
    });
});
