import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/**
 * The add-email-address wizard was English in every locale. Every locale must carry its strings
 * translated, with the same placeholders as English, and each message must format to its own text.
 * ICU reads a bare `<` as the start of a tag, so the Postmark note writes it quoted as `'<'`.
 */
const QUOTED_LESS_THAN = "'<'";
const ROOT = 'notifications-v2.emails.wizard';

/** Texts these languages write the same way as English. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    [`${ROOT}.addressPlaceholder`]: ['ar', 'bg', 'he', 'hi', 'ja', 'ko', 'ru', 'th', 'uk', 'zh'],
    [`${ROOT}.later`]: ['nl'],
};

/**
 * Names the operator types or reads as they are: the plugin settings show their field names in
 * English, and the domain, the variables and the URL shape are literal.
 */
const KEPT_AS_IS: Record<string, readonly string[]> = {
    [`${ROOT}.inboundSecret.postmark`]: ['Inbound webhook secret', 'https://postmark:<secret>@…'],
    [`${ROOT}.inboundSecret.mailgun`]: ['Webhook signing key', 'forward()'],
    [`${ROOT}.inboundSecret.everEmailRouter`]: [
        '@ever.email',
        'EVER_EMAIL_DOMAIN',
        'EVER_EMAIL_ROUTER_SECRET',
    ],
};

const SAMPLE_VALUES: Record<string, string | number> = {
    step: 2,
    providers: 'Postmark, Mailgun',
    provider: 'Postmark',
    address: 'agents@example.com',
    action: 'Confirm this address',
};

type Tree = { [key: string]: string | Tree };
type Values = Record<string, string | number>;
type MarkupValues = Record<string, string | number | ((chunks: string) => string)>;
type Translate = ((key: string, values: Values) => string) & {
    markup: (key: string, values: MarkupValues) => string;
};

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
    const locales = SAME_AS_ENGLISH_IN[path] ?? [];
    return locales.includes(locale);
}

function withSampleValues(message: string): string {
    return message
        .replaceAll(QUOTED_LESS_THAN, '<')
        .replace(/\{([A-Za-z0-9_]+)\}/g, (_, name: string) => String(SAMPLE_VALUES[name]));
}

function formatted(translate: Translate, path: string, message: string): string {
    if (message.includes('<strong>')) {
        return translate.markup(path, {
            ...SAMPLE_VALUES,
            strong: (chunks) => `<strong>${chunks}</strong>`,
        });
    }
    return translate(path, SAMPLE_VALUES);
}

const en = readLocaleBundle('en') as Tree;
const enLeaves = leaves(en, ROOT);

describe('email address wizard strings', () => {
    it('covers every path in en.json', () => {
        expect(localeNames()).toHaveLength(21);
        expect(enLeaves).toHaveLength(34);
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
            const shown = formatted(translate, path, text);
            expect(shown, `${locale}: ${path}`).toBe(withSampleValues(text));
            for (const kept of KEPT_AS_IS[path] ?? []) {
                expect(shown, `${locale}: ${path}`).toContain(kept);
            }
        }

        expect(errors).toEqual([]);
    });
});
