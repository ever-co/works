import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/**
 * The attachment panel of a Mission, Idea, Agent or Task: its heading, file count, drop zone,
 * upload state, the open and detach labels of a file and the detach failure. Every locale must
 * carry its own text for each of them, with the same placeholders, and each message must format.
 */
const PATHS = [
    'dashboard.tasksPage.detail.attachments',
    'dashboard.tasksPage.detail.fileCount',
    'dashboard.tasksPage.detail.dropFiles',
    'dashboard.tasksPage.detail.browse',
    'dashboard.tasksPage.detail.uploading',
    'dashboard.tasksPage.detail.detach',
    'dashboard.tasksPage.detail.openFile',
    'dashboard.tasksPage.detail.detachFile',
    'dashboard.tasksPage.detail.detachFailed',
] as const;

const SAMPLE_VALUES = { count: 3, filename: 'brief.pdf' };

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

/** The sample value each placeholder of the English message must show in the rendered text. */
function expectedValues(english: string): string[] {
    return placeholders(english).map((name) =>
        String(SAMPLE_VALUES[name as keyof typeof SAMPLE_VALUES]),
    );
}

const en = readLocaleBundle('en') as Tree;
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

describe('attachment panel strings', () => {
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
            expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
            const rendered = translate(path, SAMPLE_VALUES);
            for (const value of expectedValues(english)) {
                expect(rendered, `${locale}: ${path}`).toContain(value);
            }
        }

        expect(errors).toEqual([]);
    });
});
