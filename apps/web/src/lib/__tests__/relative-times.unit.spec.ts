import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');
/** The areas that show relative times. */
const AREAS = [
    'app/[locale]/(dashboard)/catalog',
    'app/[locale]/(dashboard)/settings/admin/ever-id',
    'components/agents',
    'components/catalog',
    'components/missions',
    'components/settings',
    'components/skills',
];
/** `format.relativeTime(value)` with one argument: next-intl then reports a missing current time. */
const WITHOUT_NOW = /\bformat\.relativeTime\((?:[^(),]|\([^()]*\))*,?\s*\)/;

function sourceFiles(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile())
        .filter((entry) => /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.'))
        .map((entry) => join(entry.parentPath, entry.name));
}

it('gives every relative time the current time it counts from', () => {
    const files = AREAS.flatMap((area) => sourceFiles(join(SRC, area)));
    const missing = files
        .filter((file) => WITHOUT_NOW.test(readFileSync(file, 'utf8')))
        .map((file) => relative(SRC, file));

    expect(files.length).toBeGreaterThan(AREAS.length);
    expect(missing).toEqual([]);
});
