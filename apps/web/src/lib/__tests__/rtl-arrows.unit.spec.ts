import type { AbstractIntlMessages } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { RTL_LOCALES } from '../constants';
import { readLocaleBundle } from './locale-messages';

/** An arrow in a sentence follows the reading direction: "Settings → Plugins" is "الإعدادات ← الإضافات". */
const ARROWS = ['→', '←'];

function textsOf(node: AbstractIntlMessages, prefix = ''): Array<[path: string, text: string]> {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value === 'string') {
            return [[path, value]];
        }
        return textsOf(value, path);
    });
}

function pointsLikeEnglish(english: string, text: string): boolean {
    const used = ARROWS.filter((arrow) => english.includes(arrow));
    const isOneDirection = used.length === 1;
    return isOneDirection && text.includes(used[0]);
}

describe('arrows in right-to-left locales', () => {
    const english = new Map(textsOf(readLocaleBundle('en')));

    it.each([...RTL_LOCALES])('%s turns every arrow of the English texts', (locale) => {
        const backwards = textsOf(readLocaleBundle(locale))
            .filter(([path, text]) => pointsLikeEnglish(english.get(path) ?? '', text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(backwards).toEqual([]);
    });
});
