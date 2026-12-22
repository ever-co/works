import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_DIR = resolve(process.cwd(), 'src');

/**
 * What makes a page show a date in another language than its own: a formatter that is not told the
 * page's language follows the browser's, and date-fns writes English. `Intl.DateTimeFormat('en-US')`
 * is left out: it is how the app reads the parts of a date in another time zone. So is
 * `toLocaleString('en-US')`: here it writes numbers.
 */
const NOT_THE_PAGE_LANGUAGE: readonly RegExp[] = [
    /\.toLocale(?:Date|Time)?String\(\s*(?:\)|undefined|\[\])/g,
    /\.toLocale(?:Date|Time)String\(\s*['"]en/g,
    /new Intl\.(?:DateTimeFormat|RelativeTimeFormat)\(\s*(?:\)|undefined|\[\])/g,
    /\b(?:formatDistance|formatDistanceStrict|formatDistanceToNow|formatDistanceToNowStrict|formatRelative)\(/g,
];

function isSource(name: string): boolean {
    const isCode = /\.tsx?$/.test(name);
    const isSpec = name.includes('.spec.');
    return isCode && !isSpec;
}

function sourcesUnder(path: string): string[] {
    const absolute = join(SOURCE_DIR, path);
    if (!statSync(absolute).isDirectory()) {
        return [path];
    }
    return readdirSync(absolute, { recursive: true, encoding: 'utf8' })
        .filter(isSource)
        .map((name) => join(path, name).replaceAll('\\', '/'))
        .sort();
}

function lineOf(text: string, index: number): number {
    return text.slice(0, index).split('\n').length;
}

function findings(path: string): string[] {
    const text = readFileSync(join(SOURCE_DIR, path), 'utf8');
    return NOT_THE_PAGE_LANGUAGE.flatMap((pattern) =>
        [...text.matchAll(pattern)].map(
            (match) => `${path}:${lineOf(text, match.index)} ${match[0]}`,
        ),
    );
}

/**
 * Checks that the given files and folders (relative to `src`) format every date in the page's
 * language. `components/ui/show-datetime.tsx` has the hooks to use instead.
 */
export function describePageLanguageDates(name: string, paths: readonly string[]): void {
    describe(`dates on ${name}`, () => {
        it.each(paths)('%s formats them in the language of the page', (path) => {
            const sources = sourcesUnder(path);
            expect(sources).not.toEqual([]);
            expect(sources.flatMap(findings)).toEqual([]);
        });
    });
}
