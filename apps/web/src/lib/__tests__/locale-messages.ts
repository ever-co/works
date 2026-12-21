import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import deepmerge from 'deepmerge';
import type { AbstractIntlMessages } from 'next-intl';

const MESSAGES_DIR = resolve(process.cwd(), 'messages');

export function localeNames(): string[] {
    return readdirSync(MESSAGES_DIR)
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.replace('.json', ''))
        .sort();
}

export function readLocaleBundle(locale: string): AbstractIntlMessages {
    const text = readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8');
    return JSON.parse(text) as AbstractIntlMessages;
}

/** The messages a page renders with in `locale`: English under the locale's own copy, merged as `src/i18n/request.ts` does. */
export function localeMessages(locale: string): AbstractIntlMessages {
    return deepmerge(readLocaleBundle('en'), readLocaleBundle(locale));
}
