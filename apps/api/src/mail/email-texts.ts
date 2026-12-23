import * as fs from 'fs';
import * as path from 'path';
import Handlebars from 'handlebars';
import { TEMPLATES_DIR } from './templates';
import { DEFAULT_EMAIL_LOCALE, isRightToLeft, type EmailLocale } from './email-locale';

/** The e-mails whose sentences live in `templates/texts/<locale>.json`. */
export const TRANSLATED_EMAIL_TEMPLATES = [
    'signup-confirmation',
    'forgot-password',
    'magic-link',
    'welcome',
] as const;

export type TranslatedEmailTemplate = (typeof TRANSLATED_EMAIL_TEMPLATES)[number];

export const EMAIL_TEXTS_DIR = path.join(TEMPLATES_DIR, 'texts');

/** A sentence that names the person has a twin without the name, used when there is none. */
const WITHOUT_NAME_SUFFIX = 'NoName';

type Sentences = Record<string, string>;
type TextsFile = Record<string, Sentences>;
export type TextValues = Record<string, string | number | null | undefined>;

export interface EmailText {
    /** Plain text: a subject line is not HTML, so its values are not escaped. */
    subject: string;
    /** Finished sentences for the template, with every value HTML-escaped. */
    text: Record<string, string>;
    lang: EmailLocale;
    rtl: boolean;
}

export interface WrittenEmail {
    subject: string;
    context: Record<string, unknown>;
}

const textsByLocale = new Map<EmailLocale, TextsFile>();

function readTexts(locale: EmailLocale): TextsFile {
    const cached = textsByLocale.get(locale);
    if (cached) {
        return cached;
    }
    const file = path.join(EMAIL_TEXTS_DIR, `${locale}.json`);
    const texts = JSON.parse(fs.readFileSync(file, 'utf8')) as TextsFile;
    textsByLocale.set(locale, texts);
    return texts;
}

function sentencesFor(template: TranslatedEmailTemplate, locale: EmailLocale): Sentences {
    const translated = readTexts(locale)[template];
    if (translated) {
        return translated;
    }
    return readTexts(DEFAULT_EMAIL_LOCALE)[template];
}

interface FillOptions {
    escape: boolean;
    /**
     * In a right-to-left e-mail a value written left to right ("Ever Co.") keeps its
     * own punctuation in place only when it is isolated from the sentence around it.
     */
    isolate: boolean;
}

function fill(sentence: string, values: TextValues, options: FillOptions): string {
    return sentence.replace(/\{(\w+)\}/g, (_match, key: string) => {
        const value = values[key];
        if (value === null || value === undefined) {
            throw new Error(`E-mail text needs a value for {${key}}`);
        }
        const text = String(value);
        if (!options.escape) {
            return text;
        }
        const escaped = Handlebars.escapeExpression(text);
        if (!options.isolate) {
            return escaped;
        }
        return `<bdi>${escaped}</bdi>`;
    });
}

function hasName(values: TextValues): boolean {
    return Boolean(values.firstName);
}

function sentenceToUse(sentences: Sentences, key: string, named: boolean): string {
    const withoutName = sentences[`${key}${WITHOUT_NAME_SUFFIX}`];
    if (named || withoutName === undefined) {
        return sentences[key];
    }
    return withoutName;
}

/**
 * The finished sentences of one e-mail in one language. Values are escaped exactly
 * as a `{{value}}` in the template escaped them, so a sentence can carry markup of
 * its own while a name or a link from the outside stays text.
 */
export function emailText(
    template: TranslatedEmailTemplate,
    locale: EmailLocale,
    values: TextValues,
): EmailText {
    const sentences = sentencesFor(template, locale);
    const rtl = isRightToLeft(locale);
    const named = hasName(values);
    const text: Record<string, string> = {};
    for (const key of Object.keys(sentences)) {
        const isVariant = key.endsWith(WITHOUT_NAME_SUFFIX);
        const isSubject = key === 'subject';
        if (isVariant || isSubject) {
            continue;
        }
        const chosen = sentenceToUse(sentences, key, named);
        text[key] = fill(chosen, values, { escape: true, isolate: rtl });
    }
    // The page title is text only: markup there would be shown as it is.
    text.title = fill(sentences.subject, values, { escape: true, isolate: false });
    return {
        subject: fill(sentences.subject, values, { escape: false, isolate: false }),
        text,
        lang: locale,
        rtl,
    };
}

/** The subject and the template values of a translated e-mail: its values, its sentences and its language. */
export function writtenEmail(
    template: TranslatedEmailTemplate,
    locale: EmailLocale,
    values: TextValues,
): WrittenEmail {
    const written = emailText(template, locale, values);
    return {
        subject: written.subject,
        context: { ...values, text: written.text, lang: written.lang, rtl: written.rtl },
    };
}

// The ES2022 library this project compiles against has no type for
// `Intl.DurationFormat`, which Node 26 provides.
interface DurationFormat {
    format(duration: { hours?: number; minutes?: number }): string;
}
type DurationFormatConstructor = new (locale: string, options: { style: 'long' }) => DurationFormat;

// Hebrew writes one hour as "שעה אחת", the way the app's own sign-in pages do,
// where `Intl.DurationFormat` gives "1 שעה".
const WRITTEN_DURATIONS: Partial<Record<EmailLocale, Partial<Record<number, string>>>> = {
    he: { 60: 'שעה אחת' },
};

/** "1 Stunde", "15 دقيقة": a length of time written the way the language writes it. */
export function formatDuration(locale: EmailLocale, minutes: number): string {
    const written = WRITTEN_DURATIONS[locale]?.[minutes];
    if (written) {
        return written;
    }
    const DurationFormat = (Intl as unknown as { DurationFormat: DurationFormatConstructor })
        .DurationFormat;
    const formatter = new DurationFormat(locale, { style: 'long' });
    const wholeHours = minutes % 60 === 0;
    if (wholeHours) {
        return formatter.format({ hours: minutes / 60 });
    }
    return formatter.format({ minutes });
}
