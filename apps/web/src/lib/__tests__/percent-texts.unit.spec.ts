import { describe, expect, it } from 'vitest';
import { percentText } from '@/lib/utils/number-text';
import { localeNames, readLocaleBundle } from './locale-messages';

/** Invisible marks that keep a number in order on a right-to-left page. */
const DIRECTION_MARKS = /[\u200e\u200f\u061c]/g;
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
    return percentText(42, locale).replace(DIRECTION_MARKS, '').replace('42', number);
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
