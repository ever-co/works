/** The languages an e-mail can be written in: the languages of the web app. */
export const EMAIL_LOCALES = [
    'en',
    'ar',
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
] as const;

export type EmailLocale = (typeof EMAIL_LOCALES)[number];

export const DEFAULT_EMAIL_LOCALE: EmailLocale = 'en';

const RIGHT_TO_LEFT_LOCALES: ReadonlySet<EmailLocale> = new Set(['ar', 'he']);

const KNOWN_LOCALES: ReadonlySet<string> = new Set(EMAIL_LOCALES);

/** `de`, `DE`, `de-AT` and `de_AT` are German; anything that is not one of ours is null. */
export function toEmailLocale(value: unknown): EmailLocale | null {
    if (typeof value !== 'string') {
        return null;
    }
    const primary = value.trim().toLowerCase().split(/[-_]/)[0];
    if (!KNOWN_LOCALES.has(primary)) {
        return null;
    }
    return primary as EmailLocale;
}

/** The first candidate that is one of our languages, else English. */
export function pickEmailLocale(...candidates: unknown[]): EmailLocale {
    for (const candidate of candidates) {
        const locale = toEmailLocale(candidate);
        if (locale) {
            return locale;
        }
    }
    return DEFAULT_EMAIL_LOCALE;
}

/** The locale dates and amounts are written in: English keeps the American forms it always had. */
export function intlLocaleOf(locale: EmailLocale): string {
    if (locale === DEFAULT_EMAIL_LOCALE) {
        return 'en-US';
    }
    return locale;
}

export function isRightToLeft(locale: EmailLocale): boolean {
    return RIGHT_TO_LEFT_LOCALES.has(locale);
}
