import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A rule that keeps a Fleet page as wide as the phone it is read on. jsdom
 * lays nothing out, so it is read from the sources:
 *
 *  - a grid that gets its columns from `md:` upwards still names one column
 *    below it. Without one, the column is as wide as its longest line and the
 *    cards leave the screen.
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
});
