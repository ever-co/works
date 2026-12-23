import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/**
 * The chat panel's conversation list, its agent switcher and the mention picker were English on
 * every translated page: their strings existed only in en.json. Every locale must carry them
 * translated, with the same placeholders as English, and each message must format to its own text.
 */
const PATHS = [
    'dashboard.aiChat.conversations',
    'dashboard.aiChat.mentions',
    'dashboard.aiChat.panel',
] as const;

/** Two product names and two layouts that read the same in every language. */
const SAME_IN_EVERY_LOCALE = new Set([
    'dashboard.aiChat.panel.assistant',
    'dashboard.aiChat.conversations.contextTypes.work',
    'dashboard.aiChat.conversations.nameCount',
    'dashboard.aiChat.conversations.contextChip',
]);

/** Words these languages write the same way as English. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'dashboard.aiChat.conversations.contextTypes.mission': ['de', 'fr'],
    'dashboard.aiChat.conversations.contextTypes.task': ['it', 'vi'],
    'dashboard.aiChat.conversations.contextTypes.idea': ['es', 'it'],
    'dashboard.aiChat.conversations.contextTypes.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
    'dashboard.aiChat.panel.agents': ['fr', 'nl'],
};

const SAMPLE_VALUES: Record<string, string | number> = {
    max: 60,
    count: 72,
    agent: 'Release Helper',
    type: 'Task',
    name: 'Team Handbook',
    query: 'ada',
};

type Tree = { [key: string]: string | Tree };
type Translate = (key: string, values: Record<string, string | number>) => string;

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
    if (SAME_IN_EVERY_LOCALE.has(path)) {
        return true;
    }
    const locales = SAME_AS_ENGLISH_IN[path] ?? [];
    return locales.includes(locale);
}

function withSampleValues(message: string): string {
    return message.replace(/\{([A-Za-z0-9_]+)\}/g, (_, name: string) =>
        String(SAMPLE_VALUES[name]),
    );
}

const en = readLocaleBundle('en') as Tree;
const enLeaves = PATHS.flatMap((path) => leaves(en, path));

describe('chat panel, conversation and mention strings', () => {
    it('covers every path in en.json', () => {
        expect(localeNames()).toHaveLength(21);
        expect(enLeaves).toHaveLength(47);
    });

    it.each(localeNames())('is complete, valid and translated in %s', (locale) => {
        const bundle = readLocaleBundle(locale) as Tree;
        const errors: string[] = [];
        const translate = createTranslator({
            locale,
            messages: bundle,
            onError: (error) => errors.push(error.message),
        }) as unknown as Translate;

        for (const path of enLeaves) {
            const message = at(bundle, path);
            const english = at(en, path) as string;
            expect(typeof message, `${locale}: ${path}`).toBe('string');
            const text = message as string;
            expect(placeholders(text), `${locale}: ${path}`).toEqual(placeholders(english));
            const englishAllowed = locale === 'en' || mayMatchEnglish(path, locale);
            if (!englishAllowed) {
                expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
            }
            expect(translate(path, SAMPLE_VALUES), `${locale}: ${path}`).toBe(
                withSampleValues(text),
            );
        }

        expect(errors).toEqual([]);
    });
});
