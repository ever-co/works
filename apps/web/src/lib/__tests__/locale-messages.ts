import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AbstractIntlMessages } from 'next-intl';
import type en from '../../../messages/en.json';
import { mergeMessages } from '../../i18n/merge-messages';

const MESSAGES_DIR = resolve(process.cwd(), 'messages');

type Messages = typeof en;

function readJson(locale: string): unknown {
    const text = readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8');
    return JSON.parse(text);
}

export function localeNames(): string[] {
    return readdirSync(MESSAGES_DIR)
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.replace('.json', ''))
        .sort();
}

export function readLocaleBundle(locale: string): AbstractIntlMessages {
    return readJson(locale) as AbstractIntlMessages;
}

type Tree = { [key: string]: string | Tree };

function textsUnder(node: Tree, prefix: string): [path: string, text: string][] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value] as [string, string]];
        }
        return textsUnder(value, `${path}.`);
    });
}

/** Every text a locale has of its own, with its path from the root of the bundle. */
export function textsOf(locale: string): [path: string, text: string][] {
    return textsUnder(readLocaleBundle(locale) as Tree, '');
}

/**
 * The text at `key`, from the root of the bundle, as a page in `locale` reads it before any value
 * is filled in.
 */
export function rawText(locale: string, key: string): string {
    let node: unknown = localeMessages(locale);
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown>)[part];
    }
    if (typeof node !== 'string') {
        throw new Error(`No text at ${key} in ${locale}`);
    }
    return node;
}

/** The messages a page renders with in `locale`: English under the locale's own copy, merged as `src/i18n/request.ts` does. */
export function localeMessages(locale: string): Messages {
    const english = readJson('en') as Messages;
    const own = readJson(locale) as Partial<Messages>;
    return mergeMessages<Messages>(english, own);
}
