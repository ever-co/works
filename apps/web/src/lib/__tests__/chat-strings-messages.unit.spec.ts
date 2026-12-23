import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/**
 * The chat's tool results (the running and failed tool lines, the confirmation card, the web
 * search card, the canvas chip and the stats row) were English literals. Every locale must carry
 * them translated, with the same placeholders as English, and the plural must format.
 */
const PATHS = [
    'dashboard.aiChat.toolLabels',
    'dashboard.aiChat.toolFailed',
    'dashboard.aiChat.toolFailedWithError',
    'dashboard.aiChat.connectFailed',
    'dashboard.aiChat.confirmCard',
    'dashboard.aiChat.searchResults',
    'dashboard.aiChat.inCanvas',
    'dashboard.aiChat.stats',
] as const;

/** The product word stays English in every language. */
const PRODUCT_WORD = 'dashboard.aiChat.stats.works';

/** Words these languages write the same way as English. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'dashboard.aiChat.stats.items': ['nl'],
    'dashboard.aiChat.stats.websites': ['de', 'nl'],
};

const COUNTS = [1, 2, 5, 21];
const SAMPLE_VALUES = { label: 'Deleting Work', error: 'Not found' };

type Tree = { [key: string]: string | Tree };
type Format = (key: string, values: typeof SAMPLE_VALUES & { count: number }) => string;

function at(root: Tree, path: string): string | Tree | undefined {
    let node: string | Tree | undefined = root;
    for (const key of path.split('.')) {
        if (node === undefined || typeof node === 'string') {
            return undefined;
        }
        node = node[key];
    }
    return node;
}

function leaves(root: Tree, path: string): string[] {
    const node = at(root, path);
    if (typeof node === 'string') {
        return [path];
    }
    if (node === undefined) {
        return [];
    }
    return Object.keys(node).flatMap((key) => leaves(root, `${path}.${key}`));
}

function placeholders(message: string): string[] {
    const names = [...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((match) => match[1]);
    return [...new Set(names)].sort();
}

function mayMatchEnglish(path: string, locale: string): boolean {
    if (path === PRODUCT_WORD) {
        return true;
    }
    const locales = SAME_AS_ENGLISH_IN[path] ?? [];
    return locales.includes(locale);
}

const en = readLocaleBundle('en') as Tree;
const enLeaves = PATHS.flatMap((path) => leaves(en, path));

describe('chat tool result strings', () => {
    it('covers every path in en.json', () => {
        expect(localeNames()).toHaveLength(21);
        expect(enLeaves).toHaveLength(54);
    });

    it.each(localeNames())('is complete, valid and translated in %s', (locale) => {
        const bundle = readLocaleBundle(locale) as Tree;
        const errors: string[] = [];
        const format = createTranslator({
            locale,
            messages: bundle,
            onError: (error) => errors.push(error.message),
        }) as unknown as Format;

        for (const path of enLeaves) {
            const message = at(bundle, path);
            const english = at(en, path) as string;
            expect(typeof message, `${locale}: ${path}`).toBe('string');
            expect(placeholders(message as string), `${locale}: ${path}`).toEqual(
                placeholders(english),
            );
            const englishAllowed = locale === 'en' || mayMatchEnglish(path, locale);
            if (!englishAllowed) {
                expect(message, `${locale}: ${path} is the English text`).not.toBe(english);
            }
            for (const count of COUNTS) {
                format(path, { ...SAMPLE_VALUES, count });
            }
        }

        expect(errors).toEqual([]);
    });

    it('counts one more search result in the singular', () => {
        const format = createTranslator({ locale: 'en', messages: en }) as unknown as Format;

        expect(
            format('dashboard.aiChat.searchResults.moreResults', { ...SAMPLE_VALUES, count: 1 }),
        ).toBe('+1 more result');
    });
});
