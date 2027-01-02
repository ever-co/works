import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Messages = { [key: string]: string | Messages };

const MESSAGES_FOLDER = join(__dirname, '../../../messages');

// Not after a hyphen: "--dir" is an option of a command.
const INFORMAL_PRONOUN = /(?<![\p{L}-])(du|dich|dir|dein|deine[mnrs]?)(?!\p{L})/iu;

const REQUESTS = [
    'aktiviere',
    'ändere',
    'beschreibe',
    'bestätige',
    'entferne',
    'erledige',
    'erstelle',
    'füge',
    'gib',
    'klicke',
    'kürze',
    'lade',
    'lies',
    'nutze',
    'öffne',
    'prüfe',
    'setze',
    'speichere',
    'starte',
    'stelle',
    'überprüfe',
    'verbinde',
    'verfolge',
    'versuche es',
    'verschiebe',
    'wähle',
    'warte',
];

function capitalized(word: string): string {
    return word.charAt(0).toUpperCase() + word.slice(1);
}

const REQUEST_AT_THE_START = new RegExp(
    `(?:^|[.!?:;–—] )(${REQUESTS.map(capitalized).join('|')})(?!\\p{L})(?! [Ss]ie(?!\\p{L}))`,
    'u',
);

const REQUEST_INSIDE = new RegExp(
    `(?<!\\p{L})(?:und|oder|[Bb]itte) (${REQUESTS.join('|')})(?!\\p{L})(?! Sie(?!\\p{L}))`,
    'u',
);

// "Stelle im Dokument" and "Kürze der Antwort" name a place and a length.
const NOUN_AT_THE_START = /(?:^|[.!?:;–—] )(Stelle|Kürze) (im|in|der|des)(?!\p{L})/u;

// "Speichere…" for "Saving…" says what the page is doing, it asks nothing of the reader.
const ENDS_OPEN = /^\p{Lu}[^.]*(…|\.\.\.)/u;
const ENGLISH_PROGRESS = /^[A-Z][a-z]+ing(?![a-z])/;

// Here the person speaks, to an agent or about themselves.
const SPOKEN_BY_THE_PERSON = [
    'dashboard.aiChat.suggestions.',
    'dashboard.aiChat.welcomeMessage',
    'dashboard.memoryPage.facts.emptyStarterPrompt',
    'dashboard.memoryPage.facts.emptySubtitle',
    'dashboard.meetingNew.fields.transcriptPlaceholder',
    'onboarding.profileStep.roles.',
];

// The Deploy tab of an App still mixes both forms.
const NOT_YET_FORMAL = ['dashboard.workDetail.appDeploy.'];

const LEFT_OUT = [...SPOKEN_BY_THE_PERSON, ...NOT_YET_FORMAL];

function textsOf(messages: Messages, prefix = ''): [string, string][] {
    return Object.entries(messages).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value] as [string, string]];
        }
        return textsOf(value, `${path}.`);
    });
}

function readTexts(locale: string): [string, string][] {
    const messages = JSON.parse(readFileSync(join(MESSAGES_FOLDER, `${locale}.json`), 'utf8'));
    return textsOf(messages as Messages);
}

function isProgressLabel(text: string, english: string): boolean {
    return ENDS_OPEN.test(text) && ENGLISH_PROGRESS.test(english);
}

function isInformal(text: string, english = ''): boolean {
    if (INFORMAL_PRONOUN.test(text)) {
        return true;
    }
    if (isProgressLabel(text, english)) {
        return false;
    }
    if (REQUEST_INSIDE.test(text)) {
        return true;
    }
    return REQUEST_AT_THE_START.test(text) && !NOUN_AT_THE_START.test(text);
}

describe('the German form of address', () => {
    it.each([
        'Überprüfe den Inhalt, bevor du die Aufgabe erstellst.',
        'Der Lauf wurde nicht gestartet. Versuche es erneut.',
        'Es hat nicht geklappt. Bitte versuche es.',
        'Öffne den Eintrag und ändere ihn.',
        'Stelle den Agenten wieder her.',
        'Erledige oder entferne sie.',
        'Wähle ein Work…',
    ])('refuses "%s"', (text) => {
        expect(isInformal(text)).toBe(true);
    });

    it.each([
        'Überprüfen Sie den Inhalt.',
        'Zu viele Versuche. Versuchen Sie es erneut.',
        'Details werden in Kürze geöffnet.',
        'Texte an Ort und Stelle bearbeiten',
        'Stelle im Dokument',
        'Länge und Kürze der Antwort',
        'Führen Sie den Befehl mit --dir aus',
        'Wie verbinde ich GitHub?',
    ])('accepts "%s"', (text) => {
        expect(isInformal(text)).toBe(false);
    });

    it('accepts the name of what the page is doing', () => {
        expect(isInformal('Erstelle Konto…', 'Creating account...')).toBe(false);
        expect(isInformal('Wähle ein Work…', 'Select a Work…')).toBe(true);
    });

    it('is Sie in every text the product says to a person', () => {
        const english = new Map(readTexts('en'));
        const informal = readTexts('de')
            .filter(([path]) => !LEFT_OUT.some((prefix) => path.startsWith(prefix)))
            .filter(([path, text]) => isInformal(text, english.get(path)))
            .map(([path, text]) => `${path}: ${text}`);

        expect(informal).toEqual([]);
    });
});

// "/u" and "3 u" give an hour.
const DUTCH_FORMAL_PRONOUN = /(?<![\d}] )(?<![\p{L}'’/}-])(u|uw|uzelf)(?![\p{L}'’-])/iu;

function isFormalDutch(text: string): boolean {
    return DUTCH_FORMAL_PRONOUN.test(text);
}

describe('the Dutch form of address', () => {
    it.each(['Controleer uw e-mailadres.', 'U bent afgemeld.', 'Hebt u geen account?'])(
        'refuses "%s"',
        (text) => {
            expect(isFormalDutch(text)).toBe(true);
        },
    );

    it.each([
        'Controleer je e-mailadres.',
        '{month}/mnd ({hour}/u)',
        '{hours} u {minutes} min',
        'Foto’s en menu’s',
    ])('accepts "%s"', (text) => {
        expect(isFormalDutch(text)).toBe(false);
    });

    it('is je in every text the product says to a person', () => {
        const formal = readTexts('nl')
            .filter(([, text]) => isFormalDutch(text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(formal).toEqual([]);
    });
});

const SPANISH_FORMAL_PRONOUN = /(?<!\p{L})(usted|ustedes)(?!\p{L})/iu;

const SPANISH_FORMAL_REQUESTS = [
    'actualice',
    'administre',
    'agregue',
    'añada',
    'archive',
    'compruebe',
    'conecte',
    'configure',
    'controle',
    'cree',
    'elija',
    'explore',
    'genere',
    'guarde',
    'haga',
    'ingrese',
    'inicie',
    'inspeccione',
    'instale',
    'intente',
    'introduzca',
    'permanezca',
    'pulse',
    'ramifique',
    'revise',
    'seleccione',
    'use',
    'utilice',
    'verifique',
    'vuelva',
];

const SPANISH_FORMAL_REQUEST = new RegExp(
    `(?:^|[.!?:;—] |\\()(${SPANISH_FORMAL_REQUESTS.flatMap((verb) => [verb, capitalized(verb)]).join('|')})(?!\\p{L})`,
    'u',
);

const SPANISH_OF_YOU_OR_THEM = /(?<!\p{L})sus?(?!\p{L})/iu;
const SPANISH_INFORMAL = /(?<!\p{L})(tus?|tú|te|ti|tuy[oa]s?)(?!\p{L})/iu;
const ENGLISH_YOUR = /\byour\b/i;
const ENGLISH_OF_THEM = /\b(its|their|his|her)\b/i;

/** "su" also means "its" and "their", so the English text decides. */
function saysYourAsSu(text: string, english: string): boolean {
    if (!SPANISH_OF_YOU_OR_THEM.test(text)) {
        return false;
    }
    if (SPANISH_INFORMAL.test(text)) {
        return false;
    }
    return ENGLISH_YOUR.test(english) && !ENGLISH_OF_THEM.test(english);
}

function isFormalSpanish(text: string, english = ''): boolean {
    if (SPANISH_FORMAL_PRONOUN.test(text)) {
        return true;
    }
    if (SPANISH_FORMAL_REQUEST.test(text)) {
        return true;
    }
    return saysYourAsSu(text, english);
}

describe('the Spanish form of address', () => {
    it.each([
        'Seleccione una cuenta de GitHub.',
        'El repositorio cambió. Revise la pull request.',
        '{prompt} (elija las que quiera: {options})',
        'Esto depende de usted.',
    ])('refuses "%s"', (text) => {
        expect(isFormalSpanish(text)).toBe(true);
    });

    it.each([
        'Selecciona una cuenta de GitHub.',
        'Pide a un agente que revise el documento.',
        'El agente actúa por su cuenta.',
    ])('accepts "%s"', (text) => {
        expect(isFormalSpanish(text)).toBe(false);
    });

    it('takes su for your only where the English text says so', () => {
        expect(isFormalSpanish('Sus plantillas', 'Your templates')).toBe(true);
        expect(isFormalSpanish('Sus plantillas', 'Their templates')).toBe(false);
        expect(isFormalSpanish('Tus plantillas', 'Your templates')).toBe(false);
    });

    it('is tú in every text the product says to a person', () => {
        const english = new Map(readTexts('en'));
        const formal = readTexts('es')
            .filter(([path, text]) => text !== english.get(path))
            .filter(([path, text]) => isFormalSpanish(text, english.get(path)))
            .map(([path, text]) => `${path}: ${text}`);

        expect(formal).toEqual([]);
    });
});
