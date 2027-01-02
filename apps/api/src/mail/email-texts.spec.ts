import * as fs from 'fs';
import * as path from 'path';
import { EMAIL_LOCALES } from './email-locale';
import {
    EMAIL_PHRASE_SECTIONS,
    EMAIL_TEXTS_DIR,
    TRANSLATED_EMAIL_TEMPLATES,
    emailPhrase,
    hasEmailPhrase,
    emailText,
    formatDuration,
    formatPercent,
    writeSentences,
} from './email-texts';
import { TEMPLATES_DIR } from './templates';

type TextsFile = Record<string, Record<string, string>>;

function readTexts(locale: string): TextsFile {
    return JSON.parse(fs.readFileSync(path.join(EMAIL_TEXTS_DIR, `${locale}.json`), 'utf8'));
}

function placeholders(sentence: string): string[] {
    const found = sentence.match(/\{\w+\}/g) ?? [];
    return [...found].sort();
}

const english = readTexts('en');

const VALUES = {
    appName: 'Ever Works',
    companyOwner: 'Ever Co.',
    currentYear: 2026,
    expiresIn: '1 hour',
};
const MARKUP_NAME = `<b>x</b> "Ma'ra" & co`;
const ESCAPED_NAME = '&lt;b&gt;x&lt;/b&gt; &quot;Ma&#x27;ra&quot; &amp; co';

describe('e-mail texts', () => {
    it('has one file per language of the web app, and no other', () => {
        const files = fs
            .readdirSync(EMAIL_TEXTS_DIR)
            .filter((file) => file.endsWith('.json'))
            .map((file) => path.basename(file, '.json'))
            .sort();
        expect(files).toEqual([...EMAIL_LOCALES].sort());
    });

    it('has the sentences of exactly the translated e-mails in English', () => {
        const sections = [...TRANSLATED_EMAIL_TEMPLATES, ...EMAIL_PHRASE_SECTIONS];
        expect(Object.keys(english).sort()).toEqual(sections.sort());
    });

    it.each(EMAIL_LOCALES.filter((locale) => locale !== 'en'))(
        '%s has every English sentence, with the same values in it and nothing else',
        (locale) => {
            const texts = readTexts(locale);
            expect(Object.keys(texts)).toEqual(Object.keys(english));
            for (const template of Object.keys(english)) {
                expect(Object.keys(texts[template])).toEqual(Object.keys(english[template]));
                for (const [key, sentence] of Object.entries(english[template])) {
                    const translated = texts[template][key];
                    expect({ key: `${template}.${key}`, values: placeholders(translated) }).toEqual(
                        {
                            key: `${template}.${key}`,
                            values: placeholders(sentence),
                        },
                    );
                }
            }
        },
    );

    it.each(EMAIL_LOCALES)(
        '%s keeps Work in Latin letters, no markup and no long dashes',
        (locale) => {
            const texts = readTexts(locale);
            for (const template of Object.keys(english)) {
                for (const [key, sentence] of Object.entries(texts[template])) {
                    const where = `${locale} ${template}.${key}`;
                    expect({ where, markup: /[<>]/.test(sentence) }).toEqual({
                        where,
                        markup: false,
                    });
                    // English keeps the words it always had; a translation never adds a long dash.
                    const translated = locale !== 'en';
                    const dash = translated && /[\u2013\u2014]/.test(sentence);
                    expect({ where, dash }).toEqual({ where, dash: false });
                    // "Work" the product, not the "Workspace" of an account.
                    const englishNamesWork = /\bWorks?\b/.test(english[template][key]);
                    if (englishNamesWork) {
                        expect({ where, work: sentence.includes('Work') }).toEqual({
                            where,
                            work: true,
                        });
                    }
                }
            }
        },
    );

    it.each(EMAIL_LOCALES)(
        '%s adds no full stop after the company name, which brings its own',
        (locale) => {
            const texts = readTexts(locale);
            for (const template of Object.keys(texts)) {
                for (const [key, sentence] of Object.entries(texts[template])) {
                    const where = `${locale} ${template}.${key}`;
                    const secondStop = /\{companyOwner\}[.\u3002\u0964]/.test(sentence);
                    expect({ where, secondStop }).toEqual({ where, secondStop: false });
                }
            }
        },
    );

    it.each(TRANSLATED_EMAIL_TEMPLATES)(
        '%s template uses only sentences that exist, and every one of them',
        (template) => {
            const source = fs.readFileSync(path.join(TEMPLATES_DIR, `${template}.hbs`), 'utf8');
            const used = [...source.matchAll(/\{\{\{text\.(\w+)\}\}\}/g)].map((match) => match[1]);
            const sentences = Object.keys(english[template]).filter(
                (key) => !key.endsWith('NoName') && !key.startsWith('subject') && key !== 'title',
            );
            expect([...new Set(used)].sort()).toEqual([...sentences, 'title'].sort());
        },
    );

    describe('emailText', () => {
        it('escapes a value exactly like the template did, in English and in another language', () => {
            for (const locale of ['en', 'de'] as const) {
                const { text } = emailText('welcome', locale, {
                    ...VALUES,
                    firstName: MARKUP_NAME,
                });
                expect(text.heading).toContain(ESCAPED_NAME);
                expect(text.heading).not.toContain('<b>');
            }
        });

        it('leaves the subject line as text, and escapes it for the page title', () => {
            const { subject, text } = emailText('welcome', 'fr', {
                ...VALUES,
                appName: 'Ever & "Works"',
            });
            expect(subject).toContain('Ever & "Works"');
            expect(text.title).toContain('Ever &amp; &quot;Works&quot;');
        });

        it('uses the sentence without a name when there is none', () => {
            const named = emailText('signup-confirmation', 'en', {
                ...VALUES,
                firstName: 'Mara Lind',
            });
            const unnamed = emailText('signup-confirmation', 'en', { ...VALUES, firstName: null });
            expect(named.text.heading).toBe('Welcome to Ever Works, Mara Lind');
            expect(unnamed.text.heading).toBe('Welcome to Ever Works');
            expect(unnamed.text).not.toHaveProperty('headingNoName');
        });

        it('writes Arabic and Hebrew from right to left, keeping each value apart from the sentence', () => {
            for (const locale of ['ar', 'he'] as const) {
                const { text, lang, rtl } = emailText('welcome', locale, {
                    ...VALUES,
                    firstName: MARKUP_NAME,
                });
                expect(lang).toBe(locale);
                expect(rtl).toBe(true);
                expect(text.byline).toContain('<bdi>Ever Co.</bdi>');
                expect(text.heading).toContain(`<bdi>${ESCAPED_NAME}</bdi>`);
                expect(text.title).not.toContain('<bdi>');
            }
            expect(emailText('welcome', 'de', VALUES).rtl).toBe(false);
            expect(emailText('welcome', 'de', VALUES).text.byline).not.toContain('<bdi>');
        });

        it('refuses to send a sentence with a value missing rather than leave a hole in it', () => {
            expect(() =>
                emailText('forgot-password', 'de', { ...VALUES, expiresIn: undefined }),
            ).toThrow('E-mail text needs a value for {expiresIn}');
        });
    });

    describe('writeSentences', () => {
        const SENTENCES = {
            subject: 'You have been invited to {organizationName}',
            subjectOwner: 'Claim {organizationName}',
            intro: 'Join {organizationName} on {appName}.',
        };

        it('takes the subject line the sender names, and uses it as the page title', () => {
            const written = writeSentences(
                SENTENCES,
                'en',
                { ...VALUES, organizationName: 'A & B' },
                {
                    subject: 'subjectOwner',
                },
            );
            expect(written.subject).toBe('Claim A & B');
            expect(written.text.title).toBe('Claim A &amp; B');
            expect(written.text).not.toHaveProperty('subjectOwner');
        });

        it('uses a page title of its own when the e-mail has one', () => {
            const written = writeSentences(
                { ...SENTENCES, title: 'Invitation from {appName}' },
                'en',
                {
                    ...VALUES,
                    organizationName: 'Harbor',
                },
            );
            expect(written.subject).toBe('You have been invited to Harbor');
            expect(written.text.title).toBe('Invitation from Ever Works');
        });

        it('sets a value in bold where the sentence puts it, never in the title', () => {
            const values = { ...VALUES, organizationName: 'A & B' };
            const strong = ['organizationName'];
            const english = writeSentences(SENTENCES, 'en', values, { strong });
            const arabic = writeSentences(SENTENCES, 'ar', values, { strong });
            expect(english.text.intro).toBe('Join <strong>A &amp; B</strong> on Ever Works.');
            expect(arabic.text.intro).toBe(
                'Join <bdi><strong>A &amp; B</strong></bdi> on <bdi>Ever Works</bdi>.',
            );
            expect(english.text.title).toBe('You have been invited to A &amp; B');
            expect(english.subject).toBe('You have been invited to A & B');
        });

        it('refuses a subject line it does not have', () => {
            expect(() =>
                writeSentences(SENTENCES, 'en', VALUES, { subject: 'subjectMissing' }),
            ).toThrow('E-mail text has no sentence subjectMissing');
        });
    });

    describe('emailPhrase', () => {
        it('hands the code a phrase as plain text, for the template to escape', () => {
            expect(emailPhrase('roles', 'editor', 'en')).toBe('Editor');
            expect(emailPhrase('roles', 'editor', 'de')).toBe('Bearbeiter');
            expect(emailPhrase('roles', 'owner-claim', 'en')).toBe('Owner-claim');
        });

        it('knows which phrases it has, and nothing from the object prototype', () => {
            expect(hasEmailPhrase('roles', 'viewer')).toBe(true);
            expect(hasEmailPhrase('roles', 'admin')).toBe(false);
            expect(hasEmailPhrase('roles', 'constructor')).toBe(false);
        });
    });

    describe('formatPercent', () => {
        it('keeps the English share as it was, and writes it the way another language does', () => {
            expect(formatPercent('en', 75)).toBe('75%');
            expect(formatPercent('de', 75)).toBe('75\u00a0%');
            expect(formatPercent('tr', 120)).toBe('%120');
        });
    });

    describe('formatDuration', () => {
        it.each([
            ['de', 60, '1 Stunde'],
            ['de', 15, '15 Minuten'],
            ['ar', 15, '15 دقيقة'],
            ['fr', 60, '1\u00a0heure'],
            ['ja', 15, '15 分'],
            ['he', 60, 'שעה אחת'],
            ['he', 15, '15 דקות'],
            ['he', 120, 'שעתיים'],
        ] as const)('%s writes %i minutes as %j', (locale, minutes, expected) => {
            expect(formatDuration(locale, minutes)).toBe(expected);
        });
    });
});
