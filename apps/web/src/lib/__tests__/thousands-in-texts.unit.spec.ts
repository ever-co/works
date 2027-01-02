import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/** A number of four digits or more that is written in groups, whatever stands between them. */
const GROUPED_NUMBER = /(?<![\w.,:/-])[1-9]\d{0,2}(?:[ .,\u00a0\u202f]\d{3})+(?!\w|\.\d)/g;

function textsOf(node: unknown): string[] {
    if (typeof node === 'string') {
        return [node];
    }
    return Object.values(node as Record<string, unknown>).flatMap(textsOf);
}

function groupedNumbersIn(text: string): string[] {
    return text.match(GROUPED_NUMBER) ?? [];
}

function asTheCodeWritesIt(grouped: string, locale: string): string {
    const value = Number(grouped.replace(/\D/g, ''));
    // Some languages leave four digits together, a text may still group them.
    return new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(value);
}

describe('large numbers in the translated texts', () => {
    it.each(localeNames())('are grouped the way the code does it in %s', (locale) => {
        const numbers = textsOf(readLocaleBundle(locale)).flatMap(groupedNumbersIn);
        const different = numbers.filter((number) => number !== asTheCodeWritesIt(number, locale));

        expect(numbers).not.toEqual([]);
        expect(different).toEqual([]);
    });
});
