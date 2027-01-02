import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/**
 * Labels that read English on every translated page: the cost block of a Task (who pays for its
 * builds included), the links to the Work's builds and deployments, the unread dot in the inbox
 * and the note shown when upstream pull requests are switched off. Every locale must carry its own
 * text for each of them, with the same placeholders, and each message must format.
 */
const PATHS = [
    'dashboard.tasksPage.cost.sectionTitle',
    'dashboard.tasksPage.cost.loading',
    'dashboard.tasksPage.cost.unavailable',
    'dashboard.tasksPage.cost.runs',
    'dashboard.tasksPage.cost.builds',
    'dashboard.tasksPage.cost.paidByGithub',
    'dashboard.tasksPage.cost.paidByEverWorks',
    'dashboard.tasksPage.cost.unknown',
    'dashboard.tasksPage.cost.total',
    'dashboard.tasksPage.cost.noRuns',
    'dashboard.tasksPage.cost.runLabel',
    'dashboard.tasksPage.cost.receipt',
    'dashboard.tasksPage.cost.runsTruncated',
    'dashboard.tasksPage.delivery.openBuilds',
    'dashboard.tasksPage.delivery.openDeployments',
    'dashboard.inbox.unreadDot',
    'dashboard.workDetail.upstream.refusals.disabled',
] as const;

type LabelPath = (typeof PATHS)[number];

/** Locales whose own word is spelled like the English one. */
const SAME_AS_ENGLISH_IN: Partial<Record<LabelPath, readonly string[]>> = {
    'dashboard.tasksPage.cost.total': ['es', 'fr', 'id', 'pt'],
    'dashboard.tasksPage.delivery.openBuilds': ['de', 'fr', 'nl', 'pt'],
    'dashboard.tasksPage.delivery.openDeployments': ['nl'],
};

const SAMPLE_VALUES = { count: 3, amount: '$1.20', minutes: 42, payer: 'GitHub', id: '0f3a9c2e' };

type Tree = { [key: string]: string | Tree };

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

function placeholders(message: string): string[] {
    return [...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((match) => match[1]).sort();
}

function withSampleValues(message: string): string {
    return message.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (_, name: keyof typeof SAMPLE_VALUES) =>
        String(SAMPLE_VALUES[name]),
    );
}

function mayMatchEnglish(path: LabelPath, locale: string): boolean {
    return SAME_AS_ENGLISH_IN[path]?.includes(locale) ?? false;
}

const en = readLocaleBundle('en') as Tree;
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

describe('task page and inbox labels', () => {
    it('reads every path from en.json', () => {
        expect(localeNames()).toHaveLength(21);
        for (const path of PATHS) {
            expect(typeof at(en, path), path).toBe('string');
        }
    });

    it.each(translatedLocales)('is translated in %s', (locale) => {
        const bundle = readLocaleBundle(locale) as Tree;
        const errors: string[] = [];
        const translate = createTranslator({
            locale,
            messages: bundle,
            onError: (error) => errors.push(error.message),
        }) as unknown as (key: string, values: typeof SAMPLE_VALUES) => string;

        for (const path of PATHS) {
            const english = at(en, path) as string;
            const message = at(bundle, path);
            expect(typeof message, `${locale}: ${path}`).toBe('string');
            const text = message as string;
            expect(placeholders(text), `${locale}: ${path}`).toEqual(placeholders(english));
            if (!mayMatchEnglish(path, locale)) {
                expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
            }
            expect(translate(path, SAMPLE_VALUES), `${locale}: ${path}`).toBe(
                withSampleValues(text),
            );
        }

        expect(errors).toEqual([]);
    });
});
