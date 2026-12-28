import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

/**
 * The Inbox (`dashboard.inbox`): the questions, approvals and notices that agents and Works send,
 * their filters, rows, details and replies, the Fleet messages, and the Decisions tab with its
 * filters, cards, resolutions and empty states. Most of its 131 leaves were English or missing in
 * every translated bundle. Every leaf must exist in each bundle with its own text, keep the English
 * placeholders and format.
 */
const ROOT = 'dashboard.inbox';
const ENGLISH_LEAF_COUNT = 154;

/** A position counter made only of placeholders reads the same everywhere. */
const SAME_IN_EVERY_LOCALE = new Set(['decisions.detail.positionWalker']);

/** Locales whose own word is spelled like the English one. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'decisions.filters.agentId': ['de', 'fr', 'nl', 'pl', 'vi'],
    'decisions.filters.missionId': ['de', 'fr'],
    'decisions.filters.taskId': ['it', 'vi'],
    'fleet.branch': ['de', 'it', 'nl', 'pt'],
    'fleet.node': ['de', 'id', 'nl'],
    'fleet.pullRequest': ['es', 'id', 'nl', 'pl', 'pt', 'tr', 'vi'],
    'fleet.task': ['it', 'vi'],
    'integrationSource.fallbackLabel': ['de'],
    'kind.email': ['id', 'it', 'vi'],
    'kind.mention': ['fr'],
    'kind.other': ['fr'],
    'kind.question': ['fr'],
    title: ['it', 'nl'],
};

/** Placeholders formatted as numbers or that select a plural form. */
const NUMERIC_VALUES = { count: 2 };

type Tree = { [key: string]: string | Tree };
type Wrap = (chunks: string) => string;
type Values = Record<string, string | number | Wrap>;
type Markup = (key: string, values: Values) => string;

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

function tags(message: string): string[] {
    return [...new Set([...message.matchAll(/<([A-Za-z0-9_]+)>/g)].map((match) => match[1]))];
}

function isNumeric(name: string): boolean {
    return name in NUMERIC_VALUES;
}

function wrapIn(tag: string): Wrap {
    return (chunks) => `<${tag}>${chunks}</${tag}>`;
}

/** A recognizable token for each text placeholder, the numbers for the numeric ones, each tag kept. */
function sampleValues(message: string): Values {
    const values: Values = { ...NUMERIC_VALUES };
    for (const name of placeholders(message)) {
        if (!isNumeric(name)) {
            values[name] = `[${name}]`;
        }
    }
    for (const tag of tags(message)) {
        values[tag] = wrapIn(tag);
    }
    return values;
}

function usesIcuArguments(message: string): boolean {
    return /\{\s*[A-Za-z0-9_]+\s*,/.test(message);
}

function withSampleValues(message: string, values: Values): string {
    return message.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (_, name: string) => String(values[name]));
}

/** The sample tokens an English render shows. */
function tokensIn(rendered: string): string[] {
    return rendered.match(/\[[A-Za-z0-9_]+\]/g) ?? [];
}

const en = readLocaleBundle('en') as Tree;
const paths = leaves(at(en, ROOT) as Tree, ROOT);
const englishErrors: string[] = [];
const englishMarkup = createTranslator({
    locale: 'en',
    messages: localeMessages('en'),
    onError: (error) => englishErrors.push(error.message),
}).markup as unknown as Markup;
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

describe('Inbox strings', () => {
    it('reads the Inbox leaves from en.json', () => {
        expect(localeNames()).toHaveLength(21);
        expect(paths).toHaveLength(ENGLISH_LEAF_COUNT);
        for (const key of [...SAME_IN_EVERY_LOCALE, ...Object.keys(SAME_AS_ENGLISH_IN)]) {
            expect(paths, key).toContain(`${ROOT}.${key}`);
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
        for (const path of paths) {
            const english = at(en, path) as string;
            englishMarkup(path, sampleValues(english));
        }
        expect(englishErrors).toEqual([]);
    });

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
            if (!mayMatchEnglish(path, locale)) {
                expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
            }
            for (const name of placeholders(english)) {
                expect(placeholders(text), `${locale}: ${path} drops {${name}}`).toContain(name);
            }

            const values = sampleValues(english);
            const rendered = markup(path, values);
            for (const token of tokensIn(englishMarkup(path, values))) {
                expect(rendered, `${locale}: ${path} drops ${token}`).toContain(token);
            }
            for (const tag of tags(english)) {
                expect(rendered, `${locale}: ${path} drops <${tag}>`).toContain(`<${tag}>`);
            }
            if (!usesIcuArguments(text)) {
                expect(rendered, `${locale}: ${path}`).toBe(withSampleValues(text, values));
            }
        }

        expect(errors).toEqual([]);
    });
});
