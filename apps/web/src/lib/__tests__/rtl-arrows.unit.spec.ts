import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

const COMPONENTS = join(__dirname, '..', '..');

/** The paths of an arrow or a chevron that points back to where a person came from. */
const BACK_ARROW = /M10 19l-7-7m0 0l7-7m-7 7h18|M15 19l-7-7 7-7/;

function drawnBackArrows(file: string): string[] {
    const source = readFileSync(join(COMPONENTS, file), 'utf8');
    const drawings = source.match(/<svg[\s\S]*?<\/svg>/g) ?? [];
    return drawings.filter((drawing) => BACK_ARROW.test(drawing));
}

it.each([
    'app/[locale]/(dashboard)/works/new/new-work-client.tsx',
    'components/works/detail/comparisons/ComparisonDetailClient.tsx',
])('%s turns the arrow of its way back', (file) => {
    const arrows = drawnBackArrows(file);

    expect(arrows).not.toHaveLength(0);
    expect(arrows.filter((arrow) => !arrow.includes('rtl:rotate-180'))).toEqual([]);
});

describe('arrows in right-to-left locales', () => {
    const english = new Map(textsOf(readLocaleBundle('en')));

    it.each([...RTL_LOCALES])('%s turns every arrow of the English texts', (locale) => {
        const backwards = textsOf(readLocaleBundle(locale))
            .filter(([path, text]) => pointsLikeEnglish(english.get(path) ?? '', text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(backwards).toEqual([]);
    });
});
