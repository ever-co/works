import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(__dirname, '..', '..');

/** An element cut at its end that shows a value from the data: `<span className="truncate">{doc.title}`. */
const CUT_NAME =
    /<(?!code\b)\w+\b(?:=>|[^>])*\b(?:truncate|line-clamp-\d)\b(?:=>|[^>])*>\s*\{(?:markdownExcerpt\()?(\w+(?:\??\.\w+)+)/g;

/** Values that are no names: amounts, versions, and texts the app translates. */
const NO_NAMES = new Set([
    'card.name',
    'failed.has',
    'failure.mode',
    'node.cliVersion',
    'node.daemonVersion',
    'row.value',
    'stat.title',
    'state.step',
    'view.kind',
]);

interface CutName {
    place: string;
    choosesItsDirection: boolean;
}

function componentsIn(folder: string): string[] {
    return readdirSync(join(SOURCE, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .filter((entry) => entry.name.endsWith('.tsx') && !entry.name.includes('.spec.'))
        .map((entry) => join(entry.parentPath, entry.name));
}

function cutNames(file: string): CutName[] {
    const path = relative(SOURCE, file).split(sep).join('/');
    const elements = [...readFileSync(file, 'utf8').matchAll(CUT_NAME)];

    return elements
        .filter(([, value]) => !NO_NAMES.has(value))
        .map(([element, value]) => ({
            place: `${path}: ${value}`,
            choosesItsDirection: /\bdir=/.test(element),
        }));
}

/**
 * On an Arabic page "Fleet node still offline" was cut to "…et node still
 * offline": a name written from the left lost its start.
 */
describe('a cut name on a right-to-left page', () => {
    const names = [...componentsIn('components'), ...componentsIn('app')].flatMap(cutNames);

    it('finds the names of the whole app', () => {
        expect(names.length).toBeGreaterThan(200);
    });

    it('keeps its start in the language it is written in', () => {
        const cutAtTheStart = names.filter((name) => !name.choosesItsDirection);

        expect(cutAtTheStart.map((name) => name.place)).toEqual([]);
    });

    it('stays on the side of the text around it', () => {
        const styles = readFileSync(join(SOURCE, 'app/[locale]/globals.css'), 'utf8');

        expect(styles).toMatch(
            /\[dir='auto'\]:not\(pre, input, textarea\),\s*\.truncate\[dir\] \{\s*text-align: -webkit-match-parent;\s*text-align: match-parent;/,
        );
    });
});
