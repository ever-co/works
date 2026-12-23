import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = join(__dirname, '..', '..', 'components');
const FOLDERS = ['inbox', 'kb/workbench'];

/** An element cut at its end that shows a name from the data: `<span className="truncate">{doc.title}`. */
const CUT_NAME =
    /<(?:span|Link)\b[^>]*\btruncate\b[^>]*>\s*\{\w+\.(?:title|name|filename|originalFilename|label|query|message)\b/g;

function componentsIn(folder: string): string[] {
    return readdirSync(join(COMPONENTS, folder))
        .filter((name) => name.endsWith('.tsx') && !name.includes('.spec.'))
        .map((name) => `${folder}/${name}`);
}

function cutNames(file: string): string[] {
    return readFileSync(join(COMPONENTS, file), 'utf8').match(CUT_NAME) ?? [];
}

/**
 * On an Arabic page "Fleet node still offline" was cut to "…et node still
 * offline": a name written from the left lost its start.
 */
describe('a cut name on a right-to-left page', () => {
    const files = FOLDERS.flatMap(componentsIn);

    it('finds the names of the Inbox and the knowledge base', () => {
        expect(files.flatMap(cutNames).length).toBeGreaterThan(10);
    });

    it('keeps its start in the language it is written in', () => {
        const cutAtTheStart = files.filter((file) =>
            cutNames(file).some((element) => !element.includes('dir="auto"')),
        );

        expect(cutAtTheStart).toEqual([]);
    });
});
