import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

export interface TranslatedStringsCheck {
    /** What the strings belong to, as the test report names it. */
    name: string;
    /** Message groups of en.json whose every leaf must be translated. */
    roots: readonly string[];
    /** Groups or leaves under the roots that no component reads. */
    unused?: readonly string[];
    /** At least this many English leaves are checked, so a renamed group cannot pass empty. */
    minimumLeaves: number;
    /** Product names, code and other texts that are the same in every language. */
    sameInEveryLocale?: readonly string[];
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn?: Readonly<Record<string, readonly string[]>>;
    /** Placeholders that select a plural form or take a number. */
    numericValues?: Readonly<Record<string, number>>;
}

type Node = string | { [key: string]: Node };
type Values = Record<string, string | number>;
type MarkupValues = Record<string, string | number | ((chunks: string) => string)>;
type Translate = ((key: string, values: Values) => string) & {
    markup: (key: string, values: MarkupValues) => string;
};

function at(root: Node, path: string): Node | undefined {
    let node: Node | undefined = root;
    for (const key of path.split('.')) {
        if (node === undefined || typeof node === 'string') {
            return undefined;
        }
        node = node[key];
    }
    return node;
}

function leaves(node: Node | undefined, path: string): string[] {
    if (node === undefined) {
        return [];
    }
    if (typeof node === 'string') {
        return [path];
    }
    return Object.entries(node).flatMap(([key, value]) => leaves(value, `${path}.${key}`));
}

function isUnder(path: string, group: string): boolean {
    return path === group || path.startsWith(`${group}.`);
}

function placeholderNames(message: string): string[] {
    const matches = message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g);
    return [...new Set([...matches].map((match) => match[1]))];
}

function tagNames(message: string): string[] {
    const matches = message.matchAll(/<([a-zA-Z][A-Za-z0-9]*)>/g);
    return [...new Set([...matches].map((match) => match[1]))].sort();
}

/** A token no text contains for each text placeholder, the numbers for the numeric ones. */
function sampleValues(message: string, numericValues: Readonly<Record<string, number>>): Values {
    const values: Values = { ...numericValues };
    for (const name of placeholderNames(message)) {
        if (!(name in numericValues)) {
            values[name] = `⟦${name}⟧`;
        }
    }
    return values;
}

/**
 * The sample tokens a render shows. The text of a plural option such as `one {links}` looks like a
 * placeholder to the pattern above, but it renders as plain text, so no token is expected for it.
 */
function tokensIn(rendered: string): string[] {
    const tokens = rendered.match(/⟦[A-Za-z0-9_]+⟧/g) ?? [];
    return [...new Set(tokens)].sort();
}

function render(translate: Translate, path: string, message: string, values: Values): string {
    const tags = tagNames(message);
    if (tags.length === 0) {
        return translate(path, values);
    }
    const handlers = Object.fromEntries(tags.map((tag) => [tag, (chunks: string) => chunks]));
    return translate.markup(path, { ...values, ...handlers });
}

function translator(locale: string, errors: string[]): Translate {
    return createTranslator({
        locale,
        messages: localeMessages(locale),
        onError: (error) => errors.push(error.message),
    }) as unknown as Translate;
}

/**
 * Every leaf of the given English groups exists in each bundle with its own text, formats without
 * an error and shows the same values and tags as the English one.
 */
export function checkTranslatedStrings(check: TranslatedStringsCheck): void {
    const { name, roots, minimumLeaves } = check;
    const unused = check.unused ?? [];
    const sameInEveryLocale = check.sameInEveryLocale ?? [];
    const sameAsEnglishIn = check.sameAsEnglishIn ?? {};
    const numericValues = check.numericValues ?? {};

    const en = readLocaleBundle('en') as Node;
    const paths = roots
        .flatMap((root) => leaves(at(en, root), root))
        .filter((path) => !unused.some((group) => isUnder(path, group)));
    const translatedLocales = localeNames().filter((locale) => locale !== 'en');

    function mayMatchEnglish(path: string, locale: string): boolean {
        if (sameInEveryLocale.includes(path)) {
            return true;
        }
        return sameAsEnglishIn[path]?.includes(locale) ?? false;
    }

    describe(name, () => {
        it('reads the leaves from en.json', () => {
            expect(translatedLocales).toHaveLength(20);
            expect(paths.length).toBeGreaterThanOrEqual(minimumLeaves);
            for (const path of [...sameInEveryLocale, ...Object.keys(sameAsEnglishIn)]) {
                expect(paths).toContain(path);
            }
        });

        it.each(translatedLocales)('is translated in %s', (locale) => {
            const bundle = readLocaleBundle(locale) as Node;
            const errors: string[] = [];
            const translate = translator(locale, errors);
            const translateEnglish = translator('en', errors);

            for (const path of paths) {
                const english = at(en, path) as string;
                const text = at(bundle, path);
                expect(typeof text, `${locale}: ${path} is missing`).toBe('string');
                const message = text as string;
                if (!mayMatchEnglish(path, locale)) {
                    expect(message, `${locale}: ${path} is the English text`).not.toBe(english);
                }

                expect(tagNames(message), `${locale}: ${path} tags`).toEqual(tagNames(english));
                const values = sampleValues(english, numericValues);
                const expected = render(translateEnglish, path, english, values);
                const rendered = render(translate, path, message, values);
                expect(tokensIn(rendered), `${locale}: ${path} values`).toEqual(tokensIn(expected));
            }

            expect(errors).toEqual([]);
        });
    });
}
