// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { componentTexts } from './component-texts';
import { KNOWN_COMPONENT_TEXTS } from './component-texts.known';

/**
 * A text written into a component stays English on a page in any other language. This check reads
 * every file under `app/` and `components/` and fails when one shows more such texts than
 * `component-texts.known.ts` records for it. A new text belongs in `messages/*.json`, where
 * `useTranslations` or `getTranslations` reads it.
 */

const SRC = join(__dirname, '..', '..');
const NOT_ON_A_PAGE =
    /\.(?:spec|test|stories)\.tsx?$|\.d\.ts$|\/__tests__\/|^app\/(?:api|actions)\//;

function filesOf(root: string): string[] {
    return readdirSync(join(SRC, root), { recursive: true, encoding: 'utf8' })
        .map((path) => `${root}/${path.split(sep).join('/')}`)
        .filter((file) => /\.tsx?$/.test(file) && !NOT_ON_A_PAGE.test(file));
}

function byFolder(files: string[]): Array<[folder: string, files: string[]]> {
    const folders = Map.groupBy(files, (file) => file.split('/').slice(0, 2).join('/'));
    return [...folders].sort(([one], [other]) => one.localeCompare(other));
}

/** The texts of a file that has more of them than recorded, with their lines. */
function textsBeyondTheRecord(file: string): string[] {
    const texts = componentTexts(readFileSync(join(SRC, file), 'utf8'), file);
    const known = KNOWN_COMPONENT_TEXTS[file] ?? 0;
    if (texts.length <= known) return [];

    const places = texts.map(({ line, text }) => `${file}:${line} "${text}"`);
    return [`${file} shows ${texts.length} English texts, ${known} are recorded:`, ...places];
}

describe('English texts in components', () => {
    const files = ['app', 'components'].flatMap(filesOf);

    it('reads the pages and the components', () => {
        expect(files.length).toBeGreaterThan(1000);
    });

    it.each(byFolder(files))(
        'shows no new one in %s',
        (_folder, inFolder) => {
            expect(inFolder.flatMap(textsBeyondTheRecord)).toEqual([]);
        },
        120_000,
    );

    it('keeps its record sorted, one line per file', () => {
        const recorded = Object.keys(KNOWN_COMPONENT_TEXTS);
        expect(recorded).toEqual(recorded.toSorted());
    });
});

describe('componentTexts', () => {
    const textsOf = (source: string) =>
        componentTexts(source, 'components/Garden.tsx').map(({ text }) => text);

    it.each([
        ['a text between tags', '<p>Water the plants</p>', 'Water the plants'],
        ['a lone word between tags', '<b>optional</b>', 'optional'],
        ['a label for a screen reader', '<i aria-label="Close panel" />', 'Close panel'],
        ['one half of a choice', "<p>{dry ? 'Water now' : name}</p>", 'Water now'],
        ['a fallback', "<p>{name ?? 'No name yet'}</p>", 'No name yet'],
        ['a toast', "toast.error('Could not save the plan')", 'Could not save the plan'],
        ['a table of labels', "const rows = [{ label: 'Next step' }]", 'Next step'],
    ])('finds %s', (_case, source, text) => {
        expect(textsOf(source)).toEqual([text]);
    });

    it.each([
        ['a text of the bundles', "<p>{t('water.now')}</p>"],
        ['a command', '<code>npm run build the app</code>'],
        ['class names', "<p className={cn('flex gap-2', wide && 'px-4 pt-8')} />"],
        ['a key or a path', '<Link href="/fleet/computers" data-testid="plan row" />'],
        ['a message for the developer', "throw new Error('Garden needs a provider')"],
        ['a line of the log', "console.error('Could not read the plan')"],
    ])('leaves out %s', (_case, source) => {
        expect(textsOf(source)).toEqual([]);
    });

    it('names the line of a text', () => {
        const source = 'const Garden = () => (\n    <p>Water the plants</p>\n);';
        expect(componentTexts(source, 'components/Garden.tsx')).toEqual([
            { line: 2, text: 'Water the plants' },
        ]);
    });
});
