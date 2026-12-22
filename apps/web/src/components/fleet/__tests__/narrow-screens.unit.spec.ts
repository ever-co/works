import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Three rules that keep a Fleet page readable on the phone it is read on. jsdom
 * lays nothing out, so they are read from the sources:
 *
 *  - a grid that gets its columns from `md:` upwards still names one column
 *    below it. Without one, the column is as wide as its longest line and the
 *    cards leave the screen;
 *  - a box that scrolls a table sideways is `relative`. The hidden heading of
 *    the actions column is positioned, so it would sit outside a plain box and
 *    make the whole page scroll;
 *  - a table is `break-keep`. Japanese, Chinese and Korean may break after any
 *    character, so a narrow column would write its words from top to bottom.
 */

const COMPONENTS = join(__dirname, '..', '..');

function sourcesIn(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) return sourcesIn(path);
        const isSource = entry.name.endsWith('.tsx') && !entry.name.includes('.spec.');
        return isSource ? [path] : [];
    });
}

const fleetSources = sourcesIn(join(COMPONENTS, 'fleet'));
const fleetSettingsSources = sourcesIn(join(COMPONENTS, 'settings')).filter((path) =>
    relative(join(COMPONENTS, 'settings'), path).startsWith('Fleet'),
);
const sources = [...fleetSources, ...fleetSettingsSources].map((path) => ({
    name: relative(COMPONENTS, path),
    text: readFileSync(path, 'utf8'),
}));

function classLists(text: string): string[][] {
    return [...text.matchAll(/className="([^"]*)"/g)].map((match) => match[1].split(/\s+/));
}

describe('Fleet pages on a narrow screen', () => {
    it('reads the Fleet pages and the Fleet settings', () => {
        expect(sources.length).toBeGreaterThan(50);
        expect(sources.some(({ name }) => name.startsWith('settings'))).toBe(true);
    });

    it('names one column for every grid that gets its columns on a wider screen', () => {
        const missing = sources.flatMap(({ name, text }) =>
            classLists(text)
                .filter((classes) => classes.includes('grid'))
                .filter((classes) => classes.some((one) => /^(sm|md|lg|xl):grid-cols-/.test(one)))
                .filter((classes) => !classes.some((one) => one.startsWith('grid-cols-')))
                .map((classes) => `${name}: ${classes.join(' ')}`),
        );

        expect(missing).toEqual([]);
    });

    it('keeps the hidden texts of a table inside the box that scrolls it', () => {
        const boxes = sources.flatMap(({ name, text }) =>
            [...text.matchAll(/<div className="([^"]*overflow-x-auto[^"]*)">\s*<table/g)].map(
                (match) => ({ name, classes: match[1].split(/\s+/) }),
            ),
        );

        expect(boxes.length).toBeGreaterThan(4);
        expect(boxes.filter(({ classes }) => !classes.includes('relative'))).toEqual([]);
    });

    it('keeps the words of a table whole in languages without spaces', () => {
        const tables = sources.flatMap(({ name, text }) =>
            [...text.matchAll(/<table\s+className="([^"]*)"/g)].map((match) => ({
                name,
                classes: match[1].split(/\s+/),
            })),
        );

        expect(tables.length).toBeGreaterThan(5);
        expect(tables.filter(({ classes }) => !classes.includes('break-keep'))).toEqual([]);
    });
});
