import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/** Invisible marks that keep a number in order on a right-to-left page. */
const DIRECTION_MARKS = /[\u200e\u200f\u061c]/g;
/** Newer language data writes a narrow no-break space, the texts always have the wide one. */
const NARROW_SPACE = /\u202f/g;
const NUMBER = String.raw`(?:\{\w+\}|\d+(?:[.,]\d+)?)`;
const PERCENTAGE = new RegExp(`%\\s?${NUMBER}|${NUMBER}\\s?%`, 'g');

function textsOf(node: unknown): string[] {
    if (typeof node === 'string') {
        return [node];
    }
    return Object.values(node as Record<string, unknown>).flatMap(textsOf);
}

function percentagesIn(text: string): string[] {
    return text.match(PERCENTAGE) ?? [];
}

function asTheCodeWritesIt(percentage: string, locale: string): string {
    const number = percentage.replace(/[%\s]/g, '');
    const example = new Intl.NumberFormat(locale, { style: 'percent' }).format(0.42);
    const plain = example.replace(DIRECTION_MARKS, '').replace(NARROW_SPACE, '\u00a0');
    return plain.replace('42', number);
}

describe('percentages in the translated texts', () => {
    it.each(localeNames())('look like the ones the code writes in %s', (locale) => {
        const percentages = textsOf(readLocaleBundle(locale)).flatMap(percentagesIn);
        const different = percentages.filter(
            (percentage) => percentage !== asTheCodeWritesIt(percentage, locale),
        );

        expect(percentages).not.toEqual([]);
        expect(different).toEqual([]);
    });
});
