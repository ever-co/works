import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

/**
 * A Work's knowledge base (`dashboard.workDetail.kb`) read English in every translated locale:
 * the document tree and workbench, the editor and its lock, uploads and classification, the
 * file viewers, search, links, mentions, citations, history, the side panel, the review queue,
 * facets, memory health and "Ask why". Every leaf must exist in each bundle with its own text,
 * keep the English placeholders and format.
 */
const ROOT = 'dashboard.workDetail.kb';
const ENGLISH_LEAF_COUNT = 374;

/** Locales whose own word is spelled like the English one. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'addDoc.tagsLabel': ['de', 'nl'],
    'classes.brand': ['it'],
    'classes.personas': ['de', 'es', 'fr', 'it', 'pt'],
    'classes.seo': [
        'bg',
        'de',
        'es',
        'fr',
        'he',
        'hi',
        'id',
        'it',
        'ja',
        'ko',
        'nl',
        'pl',
        'pt',
        'ru',
        'th',
        'tr',
        'uk',
        'vi',
        'zh',
    ],
    'classes.style': ['fr'],
    'classify.tagsLabel': ['de', 'nl'],
    'document.tagsLabel': ['de', 'nl'],
    'facets.badge.agent': ['de', 'fr', 'nl', 'pl'],
    'facets.typeLabel': ['fr', 'nl'],
    'mention.sections.agents': ['fr', 'nl'],
    'mention.sections.docs': ['fr'],
    'panes.editor.title': ['de', 'es', 'id', 'it', 'pt'],
    'panes.tree.title': ['fr'],
    'sidePanel.sections.description': ['fr'],
    'sidePanel.sections.status': ['de', 'id', 'nl', 'pl', 'pt'],
    'sidePanel.sections.tags': ['de', 'nl'],
    'sidePanel.sources.agent': ['de', 'fr', 'nl', 'pl'],
    'sidePanel.tokenCount': ['es', 'nl', 'pt'],
    'workbench.mention.label.agent': ['de', 'fr', 'nl', 'pl'],
    'workbench.metadata.description': ['fr'],
    'workbench.metadata.status': ['de', 'id', 'nl', 'pl', 'pt'],
    'workbench.metadata.tags.label': ['de', 'nl'],
    'workbench.metadata.title': ['id', 'nl'],
    'workbench.search.filter.status': ['de', 'id', 'nl', 'pl', 'pt'],
    'workbench.search.filter.tags': ['de', 'nl'],
    'workbench.upload.modal.description': ['fr'],
    'workbench.upload.modal.tags': ['de', 'nl'],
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

describe('knowledge base strings', () => {
    it('reads the knowledge base leaves from en.json', () => {
        expect(localeNames()).toHaveLength(21);
        expect(paths).toHaveLength(ENGLISH_LEAF_COUNT);
        for (const key of Object.keys(SAME_AS_ENGLISH_IN)) {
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
