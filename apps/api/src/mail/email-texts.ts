import * as fs from 'fs';
import * as path from 'path';
import Handlebars from 'handlebars';
import { TEMPLATES_DIR } from './templates';
import {
    DEFAULT_EMAIL_LOCALE,
    intlLocaleOf,
    isRightToLeft,
    type EmailLocale,
} from './email-locale';

/** The e-mails whose sentences live in `templates/texts/<locale>.json`. */
export const TRANSLATED_EMAIL_TEMPLATES = [
    'signup-confirmation',
    'forgot-password',
    'magic-link',
    'welcome',
    'password-changed',
    'new-device-login',
    'account-deletion',
    'account-deleted',
    'member-invitation',
    'work-invitation-claim',
    'organization-invitation',
    'budget-alert',
    'notification',
] as const;

export type TranslatedEmailTemplate = (typeof TRANSLATED_EMAIL_TEMPLATES)[number];

/**
 * Sentences the code picks and hands to a template as a value, which the template
 * escapes like any other value: the names of roles, the states of a budget alert.
 */
export const EMAIL_PHRASE_SECTIONS = [
    'roles',
    'defaults',
    'budget-alert-states',
    'trial-ending',
    'test-email',
    // The sentences of the notifications, the same as `dashboard.notificationTexts` of the web app.
    'notification-titles',
    'notification-messages',
    'notification-actions',
    'notification-phrases',
] as const;

export type EmailPhraseSection = (typeof EMAIL_PHRASE_SECTIONS)[number];

type EmailTextSection = TranslatedEmailTemplate | EmailPhraseSection;

export const EMAIL_TEXTS_DIR = path.join(TEMPLATES_DIR, 'texts');

/** A sentence that names the person has a twin without the name, used when there is none. */
const WITHOUT_NAME_SUFFIX = 'NoName';

/** `subject` and its variants (`subjectOwner`) are subject lines, never sentences of the page. */
const SUBJECT_PREFIX = 'subject';

/** A page title of its own, for an e-mail whose browser title is not its subject line. */
const TITLE_KEY = 'title';

type Sentences = Record<string, string>;
type TextsFile = Record<string, Sentences>;
export type TextValues = Record<string, string | number | null | undefined>;

export interface EmailTextOptions {
    /** The sentence that becomes the subject line when an e-mail has more than one. */
    subject?: string;
    /** Values set in bold wherever the sentence puts them. */
    strong?: readonly string[];
}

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

function sentencesFor(section: EmailTextSection, locale: EmailLocale): Sentences {
    const translated = readTexts(locale)[section];
    if (translated) {
        return translated;
    }
    return readTexts(DEFAULT_EMAIL_LOCALE)[section];
}

interface FillOptions {
    escape: boolean;
    /**
     * In a right-to-left e-mail a value written left to right ("Ever Co.") keeps its
     * own punctuation in place only when it is isolated from the sentence around it.
     */
    isolate: boolean;
    strong: ReadonlySet<string>;
}

const NOTHING_STRONG: ReadonlySet<string> = new Set();

const PLAIN: FillOptions = { escape: false, isolate: false, strong: NOTHING_STRONG };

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
        const marked = options.strong.has(key) ? `<strong>${escaped}</strong>` : escaped;
        if (!options.isolate) {
            return marked;
        }
        return `<bdi>${marked}</bdi>`;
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

function isPageSentence(key: string): boolean {
    const isVariant = key.endsWith(WITHOUT_NAME_SUFFIX);
    const isSubject = key.startsWith(SUBJECT_PREFIX);
    const isTitle = key === TITLE_KEY;
    return !isVariant && !isSubject && !isTitle;
}

function sentenceNamed(sentences: Sentences, key: string): string {
    const sentence = sentences[key];
    if (sentence === undefined) {
        throw new Error(`E-mail text has no sentence ${key}`);
    }
    return sentence;
}

/**
 * The finished sentences of one e-mail from its sentences in one language. Exported
 * for its tests; senders use `emailText`.
 */
export function writeSentences(
    sentences: Sentences,
    locale: EmailLocale,
    values: TextValues,
    options: EmailTextOptions = {},
): EmailText {
    const rtl = isRightToLeft(locale);
    const named = hasName(values);
    const strong = new Set(options.strong ?? []);
    const subjectLine = sentenceNamed(sentences, options.subject ?? SUBJECT_PREFIX);
    const text: Record<string, string> = {};
    for (const key of Object.keys(sentences)) {
        if (!isPageSentence(key)) {
            continue;
        }
        const chosen = sentenceToUse(sentences, key, named);
        text[key] = fill(chosen, values, { escape: true, isolate: rtl, strong });
    }
    // The page title is text only: markup there would be shown as it is.
    const pageTitle = sentences[TITLE_KEY] ?? subjectLine;
    text.title = fill(pageTitle, values, { escape: true, isolate: false, strong: NOTHING_STRONG });
    return {
        subject: fill(subjectLine, values, PLAIN),
        text,
        lang: locale,
        rtl,
    };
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
    options: EmailTextOptions = {},
): EmailText {
    return writeSentences(sentencesFor(template, locale), locale, values, options);
}

/** One sentence the code hands to a template as a value: plain text, which the template escapes. */
export function emailPhrase(
    section: EmailPhraseSection,
    key: string,
    locale: EmailLocale,
    values: TextValues = {},
): string {
    const sentence = sentenceNamed(sentencesFor(section, locale), key);
    return fill(sentence, values, PLAIN);
}

/** Whether a phrase section has a sentence for this key, such as a role the texts name. */
export function hasEmailPhrase(section: EmailPhraseSection, key: string): boolean {
    return Object.hasOwn(sentencesFor(section, DEFAULT_EMAIL_LOCALE), key);
}

/** The subject and the template values of a translated e-mail: its values, its sentences and its language. */
export function writtenEmail(
    template: TranslatedEmailTemplate,
    locale: EmailLocale,
    values: TextValues,
    options: EmailTextOptions = {},
): WrittenEmail {
    const written = emailText(template, locale, values, options);
    return {
        subject: written.subject,
        context: { ...values, text: written.text, lang: written.lang, rtl: written.rtl },
    };
}

/** The context of a written e-mail with one of its sentences replaced by a plain-text one. */
export function withOwnSentence(
    written: WrittenEmail,
    key: string,
    sentence: string,
): Record<string, unknown> {
    const sentences = written.context.text as Record<string, string>;
    const text = { ...sentences, [key]: Handlebars.escapeExpression(sentence) };
    return { ...written.context, text };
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

/** English keeps the words it always used; another language writes the same length its own way. */
export function lengthOfTime(locale: EmailLocale, english: string, minutes: number): string {
    if (locale === DEFAULT_EMAIL_LOCALE) {
        return english;
    }
    return formatDuration(locale, minutes);
}

/** A share of a whole: English keeps "75%", another language writes it its own way ("75 %", "%75"). */
export function formatPercent(locale: EmailLocale, percent: number): string {
    if (locale === DEFAULT_EMAIL_LOCALE) {
        return `${percent}%`;
    }
    const format = new Intl.NumberFormat(intlLocaleOf(locale), {
        style: 'percent',
        maximumFractionDigits: 0,
    });
    return format.format(percent / 100);
}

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
