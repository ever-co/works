import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(__dirname, '..', '..');

/** `pl-9`, `mr-2`, `left-3` or `text-left` keep their side in Arabic and Hebrew. `left-1/2` centres. */
const FIXED_SIDE =
    /(?<=[\s'"`:])-?(?:(?:left|right|m[lr]|p[lr])-(?!1\/2)(?:[\d.]+|auto|full|px|\[)|text-(?:left|right)\b|(?:border|rounded)-[lr]\b|rounded-[tb][lr]\b)[^\s'"`]*/g;

const TABLE_PART = /<(?:table|caption|thead|tbody|tfoot|tr|th|td)\b(?:=>|[^>])*>/g;

/** A table of code, commands or paths reads from the left everywhere. */
const READS_FROM_THE_LEFT = /\bdir="ltr"/;

function componentsIn(folder: string): string[] {
    return readdirSync(join(SOURCE, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .filter((entry) => entry.name.endsWith('.tsx') && !entry.name.includes('.spec.'))
        .map((entry) => join(entry.parentPath, entry.name));
}

function fixedSides(file: string, part: RegExp): string[] {
    const path = relative(SOURCE, file).split(sep).join('/');
    const elements = readFileSync(file, 'utf8').match(part) ?? [];

    return elements
        .filter((element) => !READS_FROM_THE_LEFT.test(element))
        .flatMap((element) => element.match(FIXED_SIDE) ?? [])
        .map((side) => `${path}: ${side}`);
}

/**
 * On an Arabic page the headings of a table stood on the left of their column
 * and the icon of a search field at the end of the field.
 */
describe('the parts every page is built from', () => {
    const files = [...componentsIn('components'), ...componentsIn('app')];

    it('places the cells of a table by the reading direction', () => {
        expect(files.flatMap((file) => fixedSides(file, TABLE_PART))).toEqual([]);
    });

    it('keeps the headings of a table at the start of their column', () => {
        const styles = readFileSync(join(SOURCE, 'app/[locale]/globals.css'), 'utf8');

        expect(styles).toMatch(/\.text-start th \{\s*text-align: inherit;/);
    });
});
