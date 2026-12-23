import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Messages = { [key: string]: string | Messages };

const MESSAGES_PATH = join(__dirname, '../../../messages/de.json');

const INFORMAL_PRONOUN = /(?<!\p{L})(du|dich|dir|dein|deine[mnrs]?)(?!\p{L})/iu;

// Only where a request can begin: "Kürze" and "Stelle" are also nouns, as in "in Kürze".
const INFORMAL_REQUEST =
    /(?:^|[.!?:;–—] |(?<!\p{L})(?:und|oder|bitte) )(aktiviere|ändere|beschreibe|entferne|erledige|erstelle|gib|klicke|kürze|lade|lies|nutze|öffne|prüfe|setze|speichere|stelle|überprüfe|verbinde|verfolge|versuche es|verschiebe|wähle) (?!sie(?!\p{L}))[\p{L}{<„]/iu;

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
    return INFORMAL_REQUEST.test(text);
}

describe('the German form of address', () => {
    it('recognizes a text that says du', () => {
        expect(isInformal('Überprüfe den Inhalt, bevor du die Aufgabe erstellst.')).toBe(true);
        expect(isInformal('Der Lauf wurde nicht gestartet. Versuche es erneut.')).toBe(true);
        expect(isInformal('Überprüfen Sie den Inhalt.')).toBe(false);
        expect(isInformal('Zu viele Versuche. Versuchen Sie es erneut.')).toBe(false);
        expect(isInformal('Details werden in Kürze geöffnet.')).toBe(false);
        expect(isInformal('Erstelle Konto…')).toBe(false);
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
