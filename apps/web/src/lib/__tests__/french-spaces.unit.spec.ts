import { describe, expect, it } from 'vitest';
import { readLocaleBundle } from './locale-messages';

type Tree = { [key: string]: string | Tree };

/** Code and addresses keep the spaces they have. */
const CODE_OR_ADDRESS = /`[^`]*`|<code>.*?<\/code>|https?:\/\/\S+/g;

/**
 * French puts a space before these signs that must not break the line, or the sign starts the next
 * one: a narrow one (U+202F) before ; ! ? and a wide one (U+00A0) before : and inside « ».
 */
const WRONG_SPACES = [/[ \u00a0][;!?]/, /[ \u202f][:»]/, /«[ \u202f]/];

function hasWrongSpace(text: string): boolean {
    const prose = text.replace(CODE_OR_ADDRESS, '');
    return WRONG_SPACES.some((pattern) => pattern.test(prose));
}

function textsWithWrongSpaces(node: Tree, prefix = ''): string[] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value !== 'string') {
            return textsWithWrongSpaces(value, `${path}.`);
        }
        if (hasWrongSpace(value)) {
            return [`${path}: ${value}`];
        }
        return [];
    });
}

describe('the French texts', () => {
    it('never let a sign start a line', () => {
        expect(textsWithWrongSpaces(readLocaleBundle('fr') as Tree)).toEqual([]);
    });
});
