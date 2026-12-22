import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

type Tree = { [key: string]: string | Tree };
type Wrap = (chunks: string) => string;
type Values = Record<string, string | number | Wrap>;
type Markup = (key: string, values: Values) => string;

/** One group of the message bundles whose texts must be translated in every locale. */
export interface AreaStrings {
    name: string;
    /** Path of the group in the bundles. Every other path below is relative to it. */
    root: string;
    /** Groups of the root to check. Left out, the whole root is checked. */
    groups?: readonly string[];
    /** Names, codes and formats that read the same in every language. */
    sameInEveryLocale?: readonly string[];
    /** Locales whose own text is spelled like the English one. */
    sameAsEnglishIn?: Readonly<Record<string, readonly string[]>>;
    /** Leaves no screen shows, left out of the check. */
    notRendered?: readonly string[];
    /**
     * Parts of the group that belong to another area, left out of the check: a group leaves out every
     * leaf under it, and a name ending in `*` every leaf whose name starts with the rest.
     */
    leftOut?: readonly string[];
    /** How many leaves the check reads, so a leaf that moves out of the group fails it. */
    leafCount?: number;
    /** Values of the placeholders that are formatted as numbers or select a plural form. */
    numericValues?: Readonly<Record<string, number>>;
    /** Also require each plural form the language uses. Off by default: some older texts lack forms. */
    requirePluralForms?: boolean;
}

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

function placeholders(message: string): string[] {
    const matches = message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g);
    return [...new Set([...matches].map((match) => match[1]))];
}

/**
 * The placeholders a message names. The pattern above also matches the text of a plural or select
 * option such as `one {run}`, so a match right after an option name is left out.
 */
function argumentNames(message: string): string[] {
    const names: string[] = [];
    for (const match of message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)) {
        const before = message.slice(0, match.index);
        const isOptionText = /[,}]\s*[^\s{}]+\s*$/.test(before);
        if (!isOptionText) {
            names.push(match[1]);
        }
    }
    return [...new Set(names)];
}

function tags(message: string): string[] {
    const matches = message.matchAll(/<([A-Za-z0-9_]+)>/g);
    return [...new Set([...matches].map((match) => match[1]))];
}

function wrapIn(tag: string): Wrap {
    return (chunks) => `<${tag}>${chunks}</${tag}>`;
}

/** Placeholders with a format of their own: `{count, plural, ...}`, `{mode, select, ...}`, `{size, number}`. */
function icuArguments(message: string): string[] {
    const matches = message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*,/g);
    return [...new Set([...matches].map((match) => match[1]))];
}

/** The option names of the plural whose options start at `from`: `=0`, `one`, `other`. */
function optionNames(message: string, from: number): string[] {
    const names: string[] = [];
    let depth = 0;
    let name = '';
    for (const character of message.slice(from)) {
        if (character === '{') {
            if (depth === 0) {
                names.push(name.trim());
                name = '';
            }
            depth += 1;
        } else if (character === '}') {
            depth -= 1;
        } else if (depth === 0) {
            name += character;
        }
        if (depth < 0) {
            break;
        }
    }
    return names;
}

/** They select every plural form the supported languages use for whole numbers below one million. */
const PLURAL_SAMPLES = [0, 1, 2, 3, 5, 11, 21, 100];

/** The plural forms `locale` uses that a plural of the message leaves out. */
function missingPluralForms(message: string, locale: string): string[] {
    const rules = new Intl.PluralRules(locale);
    const missing = new Set<string>();
    for (const start of message.matchAll(/\{\s*[A-Za-z0-9_]+\s*,\s*plural\s*,/g)) {
        const names = optionNames(message, start.index + start[0].length);
        for (const sample of PLURAL_SAMPLES) {
            const form = rules.select(sample);
            const isWritten = names.includes(form) || names.includes(`=${sample}`);
            if (!isWritten) {
                missing.add(form);
            }
        }
    }
    return [...missing];
}

/** A number for each placeholder the message formats, a recognizable token for the others, each tag kept. */
function sampleValues(message: string, numericValues: Readonly<Record<string, number>>): Values {
    const values: Values = {};
    const formatted = icuArguments(message);
    for (const name of placeholders(message)) {
        const isNumeric = formatted.includes(name) && name in numericValues;
        values[name] = isNumeric ? numericValues[name] : `⟦${name}⟧`;
    }
    for (const tag of tags(message)) {
        values[tag] = wrapIn(tag);
    }
    return values;
}

/**
 * ICU apostrophe quoting, as the formatter reads it: `''` shows one apostrophe, and an apostrophe
 * before one of the given syntax characters shows the text up to the next lone apostrophe, or to the
 * end, as it is.
 */
const QUOTING = (syntax: string) => `''|'([${syntax}](?:[^']|'')*)(?:'|$)`;

/** A placeholder or quoted text of a message without a plural, where `#` is plain text. */
const TEXT_TOKEN = new RegExp(`${QUOTING('{}<>')}|\\{\\s*([A-Za-z0-9_]+)\\s*\\}`, 'g');

/** Inside a plural an apostrophe before `#` quotes as well; reading it so everywhere only hides more. */
const QUOTED_TEXT = new RegExp(QUOTING('{}<>#'), 'g');

function withSampleValues(message: string, values: Values): string {
    return message.replace(
        TEXT_TOKEN,
        (_, quoted: string | undefined, name: string | undefined) => {
            if (name !== undefined) {
                return String(values[name]);
            }
            if (quoted !== undefined) {
                return quoted.split("''").join("'");
            }
            return "'";
        },
    );
}

/** The message without the text an apostrophe hides from the formatter. */
function withoutQuotedText(message: string): string {
    return message.replace(QUOTED_TEXT, '');
}

/**
 * The tags and formatted arguments of the English text that an apostrophe of the translation hides,
 * as in `l'<b>aide</b> d'Ever`: the page then shows them as raw text.
 */
export function hiddenByQuoting(english: string, translation: string): string[] {
    const visibleEnglish = withoutQuotedText(english);
    const visibleTranslation = withoutQuotedText(translation);
    const hidden: string[] = [];
    for (const tag of tags(visibleEnglish)) {
        const isVisible = tags(visibleTranslation).includes(tag);
        if (!isVisible) {
            hidden.push(`<${tag}>`);
        }
    }
    for (const name of icuArguments(visibleEnglish)) {
        const isVisible = icuArguments(visibleTranslation).includes(name);
        if (!isVisible) {
            hidden.push(`{${name}, ...}`);
        }
    }
    return hidden;
}

/** The sample tokens an English render shows. No text uses their brackets, unlike the ones of a Markdown link. */
function tokensIn(rendered: string): string[] {
    return rendered.match(/⟦[A-Za-z0-9_]+⟧/g) ?? [];
}

function isLeftOut(key: string, entry: string): boolean {
    if (entry.endsWith('*')) {
        return key.startsWith(entry.slice(0, -1));
    }
    return key === entry || key.startsWith(`${entry}.`);
}

/**
 * Every leaf of the area must exist in each bundle with its own text, keep the English
 * placeholders, plurals and rich-text tags, and format without an error, in English as in every
 * translation.
 */
export function describeAreaStrings(area: AreaStrings): void {
    const numericValues = area.numericValues ?? { count: 3 };
    const sameInEveryLocale = area.sameInEveryLocale ?? [];
    const sameAsEnglishIn = area.sameAsEnglishIn ?? {};
    const notRendered = area.notRendered ?? [];
    const leftOut = area.leftOut ?? [];

    const en = readLocaleBundle('en') as Tree;
    const roots = area.groups?.map((group) => `${area.root}.${group}`) ?? [area.root];
    const allPaths = roots.flatMap((root) => leaves(at(en, root) as Tree, root));
    const relative = (path: string) => path.slice(area.root.length + 1);
    const isChecked = (path: string): boolean => {
        const key = relative(path);
        const isShown = !notRendered.includes(key);
        const isInArea = !leftOut.some((entry) => isLeftOut(key, entry));
        return isShown && isInArea;
    };
    const paths = allPaths.filter(isChecked);
    const englishMarkup = createTranslator({ locale: 'en', messages: localeMessages('en') })
        .markup as unknown as Markup;

    const mayMatchEnglish = (path: string, locale: string): boolean => {
        const key = relative(path);
        if (sameInEveryLocale.includes(key)) {
            return true;
        }
        return sameAsEnglishIn[key]?.includes(locale) ?? false;
    };

    describe(`${area.name} strings`, () => {
        it(`reads the ${area.name} leaves from en.json`, () => {
            expect(localeNames()).toHaveLength(21);
            expect(paths).not.toHaveLength(0);
            const listed = [...sameInEveryLocale, ...Object.keys(sameAsEnglishIn), ...notRendered];
            for (const key of listed) {
                expect(allPaths, key).toContain(`${area.root}.${key}`);
            }
            for (const entry of leftOut) {
                const matchesLeaves = allPaths.some((path) => isLeftOut(relative(path), entry));
                expect(matchesLeaves, entry).toBe(true);
            }
            if (area.leafCount !== undefined) {
                expect(paths).toHaveLength(area.leafCount);
            }
        });

        it('gives no tag the name of a placeholder, so a rich render can fill both', () => {
            for (const path of paths) {
                const english = at(en, path) as string;
                const shared = tags(english).filter((tag) => placeholders(english).includes(tag));
                expect(shared, path).toEqual([]);
            }
        });

        it('formats every English leaf with the sample values', () => {
            const errors: string[] = [];
            const markup = createTranslator({
                locale: 'en',
                messages: localeMessages('en'),
                onError: (error) => errors.push(error.message),
            }).markup as unknown as Markup;

            for (const path of paths) {
                const english = at(en, path) as string;
                markup(path, sampleValues(english, numericValues));
            }

            expect(errors).toEqual([]);
        });

        const translatedLocales = localeNames().filter((locale) => locale !== 'en');
        it.each(translatedLocales)('is translated in %s', (locale) => {
            const bundle = readLocaleBundle(locale) as Tree;
            const errors: string[] = [];
            const translator = createTranslator({
                locale,
                messages: localeMessages(locale),
                onError: (error) => errors.push(error.message),
            });
            const markup = translator.markup as unknown as Markup;

            for (const path of paths) {
                const english = at(en, path) as string;
                const message = at(bundle, path);
                expect(typeof message, `${locale}: ${path} is missing`).toBe('string');
                const text = message as string;
                if (english.trim() !== '') {
                    expect(text.trim(), `${locale}: ${path} is blank`).not.toBe('');
                }
                if (!mayMatchEnglish(path, locale)) {
                    expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
                }

                for (const name of icuArguments(english)) {
                    const kept = icuArguments(text);
                    expect(kept, `${locale}: ${path} drops {${name}, ...}`).toContain(name);
                }
                for (const name of argumentNames(english)) {
                    expect(placeholders(text), `${locale}: ${path} drops {${name}}`).toContain(
                        name,
                    );
                }
                expect(
                    hiddenByQuoting(english, text),
                    `${locale}: ${path} hides behind an apostrophe`,
                ).toEqual([]);

                if (area.requirePluralForms) {
                    const missing = missingPluralForms(text, locale);
                    expect(missing, `${locale}: ${path} lacks plural forms`).toEqual([]);
                }

                const values = sampleValues(english, numericValues);
                const rendered = markup(path, values);
                for (const token of tokensIn(englishMarkup(path, values))) {
                    expect(rendered, `${locale}: ${path} drops ${token}`).toContain(token);
                }
                for (const tag of tags(english)) {
                    expect(rendered, `${locale}: ${path} drops <${tag}>`).toContain(`<${tag}>`);
                }
                if (icuArguments(text).length === 0) {
                    expect(rendered, `${locale}: ${path}`).toBe(withSampleValues(text, values));
                }
            }

            expect(errors).toEqual([]);
        });
    });
}
