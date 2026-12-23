import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';
import { readLocaleBundle } from './locale-messages';

const SOURCE = join(__dirname, '..', '..');
const ENGLISH = readLocaleBundle('en');

const TRANSLATOR =
    /const\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)(?:<[^>]*>)?\(\s*(?:'([^']*)')?\s*\)/g;
const CALL_WITHOUT_VALUES = /\b(\w+)\(\s*'([\w.-]+)'\s*,?\s*\)/g;
/** `'{name}'` in quotes is plain text for the formatter. */
const QUOTED = /'\{[^']*'/g;
const VALUE = /\{\s*[a-zA-Z_]\w*\s*[,}]/;

function componentFiles(): string[] {
    return readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.tsx?$/.test(name))
        .filter((name) => !name.includes('.spec.'))
        .map((name) => join(SOURCE, name));
}

function englishText(key: string): string | undefined {
    let node: unknown = ENGLISH;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    return typeof node === 'string' ? node : undefined;
}

function needsValues(text: string): boolean {
    return VALUE.test(text.replace(QUOTED, ''));
}

/** The namespaces of each translator in a file. Two components of one file may both call theirs `t`. */
function translatorsOf(source: string): Map<string, string[]> {
    const translators = new Map<string, string[]>();
    for (const [, name, namespace = ''] of source.matchAll(TRANSLATOR)) {
        const known = translators.get(name) ?? [];
        translators.set(name, [...known, namespace]);
    }
    return translators;
}

function callsWithMissingValues(file: string): string[] {
    const source = readFileSync(file, 'utf8');
    const translators = translatorsOf(source);
    const missing = new Set<string>();
    for (const [, name, key] of source.matchAll(CALL_WITHOUT_VALUES)) {
        const texts = (translators.get(name) ?? [])
            .map((namespace) => englishText([namespace, key].filter(Boolean).join('.')))
            .filter((text) => text !== undefined);
        if (texts.length > 0 && texts.every(needsValues)) {
            missing.add(`${relative(SOURCE, file).replaceAll('\\', '/')}: ${key}`);
        }
    }
    return [...missing];
}

/** Without its values a text cannot be written, and the page shows the name of the text instead. */
it('gives every text the values it names', () => {
    expect(componentFiles().flatMap(callsWithMissingValues)).toEqual([]);
}, 60_000);
