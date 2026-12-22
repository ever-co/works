import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTranslator, type AbstractIntlMessages } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

const SOURCE_DIR = resolve(process.cwd(), 'src');

interface Leaf {
    path: string;
    text: string;
}

function leavesOf(node: AbstractIntlMessages, prefix = ''): Leaf[] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value === 'string') {
            return [{ path, text: value }];
        }
        return leavesOf(value, path);
    });
}

function sourceFiles(): string[] {
    return readdirSync(SOURCE_DIR, { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.tsx?$/.test(name))
        .filter((name) => !/\.(?:spec|test)\.|__tests__/.test(name))
        .map((name) => readFileSync(join(SOURCE_DIR, name), 'utf8'));
}

function textsThatDoNotCompile(locale: string): Leaf[] {
    const bundle = readLocaleBundle(locale);
    let isInvalid = false;
    const t = createTranslator({
        locale,
        messages: bundle,
        onError: (error) => {
            isInvalid ||= error.code === 'INVALID_MESSAGE';
        },
        getMessageFallback: () => '',
    }) as unknown as (key: string, values: Record<string, string>) => string;

    return leavesOf(bundle).filter(({ path, text }) => {
        const hasSyntax = /[<{]/.test(text);
        if (!hasSyntax) {
            return false;
        }
        isInvalid = false;
        t(path, {});
        return isInvalid;
    });
}

function escaped(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whether a file calls `t('<rest of the key>', values)` and names the namespace in front of it. */
function isReadWithValues(path: string, sources: readonly string[]): boolean {
    const keys = path.split('.');
    return keys.some((_, index) => {
        const namespace = keys.slice(0, index).join('.');
        const key = keys.slice(index).join('.');
        const call = new RegExp(`\\(\\s*['"\`]${escaped(key)}['"\`]\\s*,\\s*[^\\s)]`);
        const mention = new RegExp(`['"\`]${escaped(namespace)}['"\`]`);
        return sources.some((source) => {
            const isInNamespace = index === 0 || mention.test(source);
            return isInNamespace && call.test(source);
        });
    });
}

/**
 * A text with an unescaped `<slug>` or `{{name}}` does not compile. next-intl returns it as it is
 * while the call passes no values, and shows the raw key as soon as it passes any. Write such parts
 * as ICU literals: `'<slug>'`.
 */
describe('message syntax', () => {
    const sources = sourceFiles();

    it.each(localeNames())('compiles every text the code reads with values in %s', (locale) => {
        const broken = textsThatDoNotCompile(locale)
            .filter(({ path }) => isReadWithValues(path, sources))
            .map(({ path, text }) => `${path}: ${text}`);

        expect(broken).toEqual([]);
    });
});
