import { describe, expect, it } from 'vitest';
import { readLocaleBundle } from './locale-messages';

/**
 * German copy that read oddly on the page: the footer's version line named the build with
 * the verb "Bauen", and the Work status card said "Bearbeite…", a first-person verb, while
 * a Work was generating.
 */

type Tree = { [key: string]: string | Tree };

function german(path: string): string | Tree | undefined {
    let node: string | Tree | undefined = readLocaleBundle('de') as Tree;
    for (const key of path.split('.')) {
        if (node === undefined || typeof node === 'string') {
            return undefined;
        }
        node = node[key];
    }
    return node;
}

/** Here "item" is not an entry of a Work: files, things to move, a parent, a card of the catalog. */
const OTHER_ITEMS =
    /^(fleet|organizations\.upgrade|dashboard\.skillsPage\.newPage|dashboard\.templates\.card)\./;

function textsOf(node: Tree, prefix = ''): [path: string, text: string][] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value] as [string, string]];
        }
        return textsOf(value, `${path}.`);
    });
}

describe('German wording', () => {
    it('calls an item of a Work "Eintrag" everywhere', () => {
        const otherWords = textsOf(readLocaleBundle('de') as Tree)
            .filter(([path]) => !OTHER_ITEMS.test(path))
            .filter(([, text]) => /\bElement|Werkeintr|Artikeldaten/.test(text));

        expect(otherWords).toEqual([]);
    });

    it('names the build in the footer version line with the noun German pages use for a build', () => {
        const buildNoun = german('dashboard.workDetail.appDeploy.history.build');

        expect(buildNoun).toBe('Build');
        expect(german('common.footer.build')).toBe(buildNoun);
    });

    it.each([
        'dashboard.workDetail.statusCard.generating.processing',
        'dashboard.workDetail.statusCard.generating.description',
    ])('says %s in the passive, not as a first-person verb', (path) => {
        const message = german(path);

        expect(typeof message, `${path} is missing from de.json`).toBe('string');
        expect(message).toMatch(/wird verarbeitet…$/i);
        expect(message).not.toMatch(/^Bearbeite\b/);
    });

    it.each([
        ['promoteToRecurring', 'In eine wiederkehrende Aufgabe umwandeln'],
        ['demote', 'In eine einmalige Aufgabe umwandeln'],
    ])('says what the %s button of a Task makes of it', (button, text) => {
        expect(german(`dashboard.tasksPage.recurring.${button}`)).toBe(text);
    });

    it('names the button to repeat a Task in the hint above it', () => {
        const hint = german('dashboard.tasksPage.recurring.inactiveHint');

        expect(hint).toContain('Wandeln Sie sie in eine wiederkehrende Aufgabe um');
    });
});
