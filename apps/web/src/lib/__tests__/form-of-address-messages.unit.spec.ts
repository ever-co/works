import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Messages = { [key: string]: string | Messages };

const MESSAGES_PATH = join(__dirname, '../../../messages/de.json');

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

// "Speichere…" says what the page is doing, it asks nothing of the reader.
const PROGRESS_LABEL = /^\p{Lu}[^.]*(…|\.\.\.)/u;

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

function isInformal(text: string): boolean {
    if (INFORMAL_PRONOUN.test(text)) {
        return true;
    }
    if (PROGRESS_LABEL.test(text)) {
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
        'Erstelle Konto…',
    ])('accepts "%s"', (text) => {
        expect(isInformal(text)).toBe(false);
    });

    it('is Sie in every text the product says to a person', () => {
        const messages = JSON.parse(readFileSync(MESSAGES_PATH, 'utf8')) as Messages;
        const informal = textsOf(messages)
            .filter(([path]) => !LEFT_OUT.some((prefix) => path.startsWith(prefix)))
            .filter(([, text]) => isInformal(text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(informal).toEqual([]);
    });
});
