import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

/**
 * The integration keys section of the API keys settings (`dashboard.settings.apiKeys.integration`)
 * existed only in en.json, so every translated page showed it in English: the list, its kinds and
 * columns, the creation dialog and its scopes, the one-time reveal, revoking and the errors. Every
 * leaf must exist in each bundle with its own text, keep the English placeholders and format.
 */
const ROOT = 'dashboard.settings.apiKeys.integration';
const ENGLISH_LEAF_COUNT = 63;

/** Product names, the same in every language. */
const SAME_IN_EVERY_LOCALE = new Set([
    'dialog.presets.ever-gauzy',
    'kinds.ever-gauzy',
    'kinds.ever-si',
]);

/** Locales whose own word is spelled like the English one. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'columns.actions': ['fr'],
    'columns.name': ['de'],
    'dialog.expirationLabel': ['fr'],
    'dialog.nameLabel': ['de'],
    'kinds.generic': ['de'],
};

/** Placeholders that select a plural form. */
const NUMERIC_VALUES = { count: 3 };

type Tree = { [key: string]: string | Tree };
type Values = Record<string, string | number>;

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

function leaves(node: Tree, prefix: string): string[] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = `${prefix}.${key}`;
        if (typeof value === 'string') {
            return [path];
        }
        return leaves(value, path);
    });
}

function relative(path: string): string {
    return path.slice(ROOT.length + 1);
}

function mayMatchEnglish(path: string, locale: string): boolean {
    if (SAME_IN_EVERY_LOCALE.has(relative(path))) {
        return true;
    }
    return SAME_AS_ENGLISH_IN[relative(path)]?.includes(locale) ?? false;
}

function placeholders(message: string): string[] {
    return [
        ...new Set([...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((match) => match[1])),
    ];
}

function isNumeric(name: string): boolean {
    return name in NUMERIC_VALUES;
}

/** A recognizable token for each text placeholder, the numbers for the numeric ones. */
function sampleValues(names: string[]): Values {
    const values: Values = { ...NUMERIC_VALUES };
    for (const name of names) {
        if (!isNumeric(name)) {
            values[name] = `[${name}]`;
        }
    }
    return values;
}

function usesIcuArguments(message: string): boolean {
    return /\{\s*[A-Za-z0-9_]+\s*,/.test(message);
}

function withSampleValues(message: string, values: Values): string {
    return message.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (_, name: string) => String(values[name]));
}

/**
 * The sample tokens an English render shows. A plural option's text such as `one {links}` looks
 * like a placeholder to the pattern above, but it renders as plain text, so it is not expected.
 */
function tokensIn(rendered: string): string[] {
    return rendered.match(/\[[A-Za-z0-9_]+\]/g) ?? [];
}

const en = readLocaleBundle('en') as Tree;
const paths = leaves(at(en, ROOT) as Tree, ROOT);
const translateEnglish = createTranslator({
    locale: 'en',
    messages: localeMessages('en'),
}) as unknown as (key: string, values: Values) => string;
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

describe('integration keys strings', () => {
    it('reads the integration keys leaves from en.json', () => {
        expect(localeNames()).toHaveLength(21);
        expect(paths).toHaveLength(ENGLISH_LEAF_COUNT);
        for (const key of [...SAME_IN_EVERY_LOCALE, ...Object.keys(SAME_AS_ENGLISH_IN)]) {
            expect(paths, key).toContain(`${ROOT}.${key}`);
        }
    });

    it.each(translatedLocales)('is translated in %s', (locale) => {
        const bundle = readLocaleBundle(locale) as Tree;
        const errors: string[] = [];
        const translate = createTranslator({
            locale,
            messages: localeMessages(locale),
            onError: (error) => errors.push(error.message),
        }) as unknown as (key: string, values: Values) => string;

        for (const path of paths) {
            const english = at(en, path) as string;
            const message = at(bundle, path);
            expect(typeof message, `${locale}: ${path} is missing`).toBe('string');
            const text = message as string;
            if (!mayMatchEnglish(path, locale)) {
                expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
            }

            const values = sampleValues(placeholders(english));
            const rendered = translate(path, values);
            for (const token of tokensIn(translateEnglish(path, values))) {
                expect(rendered, `${locale}: ${path} drops ${token}`).toContain(token);
            }
            if (!usesIcuArguments(text)) {
                expect(rendered, `${locale}: ${path}`).toBe(withSampleValues(text, values));
            }
        }

        expect(errors).toEqual([]);
    });
});
