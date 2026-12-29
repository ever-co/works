// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOT = resolve(process.cwd(), 'src');

// `text-muted-dark` has 4.1:1 on the page of the dark theme, so every opacity below it is too
// faint for text (70 percent: 2.6:1). `text-secondary-dark` has 7.8:1 and reaches the needed
// 4.5:1 down to 80 percent.
const FADED = /dark:(?:[a-z-]+:)*text-text-(?:muted-dark\/\d+|secondary-dark\/[1-7]?\d(?!\d))/g;

/** What may be that faint, once in each file: a picture without a meaning, a control that is off. */
const NOT_READ: Record<string, string> = {
    'components/ai/ChatHistory.tsx': 'icon over the empty list',
    'components/tasks/TaskDetailClient.tsx': 'status that cannot be chosen',
    'components/works/detail/activity/EmptyState.tsx': 'icon over the empty list',
    'components/works/detail/home-page/HomePageEditor.tsx': 'icon over the empty page',
    'components/works/detail/kb/KbSidePanel.tsx': 'history button that is off',
    'components/works/detail/pull-requests/WorkPullRequestsClient.tsx': 'icon over the empty list',
};

function sourceFiles(): string[] {
    return readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.tsx?$/.test(file) && !file.includes('.spec.'))
        .map((file) => join(SOURCE_ROOT, file));
}

/** The path of the file, once for each faded class in it. */
function fadedIn(file: string): string[] {
    const path = relative(SOURCE_ROOT, file).replaceAll('\\', '/');
    const classes = readFileSync(file, 'utf8').match(FADED) ?? [];
    return classes.map(() => path);
}

describe('small grey text in the dark theme', () => {
    it.each([
        ['dark:text-text-muted-dark/70', true],
        ['dark:placeholder:text-text-muted-dark/50', true],
        ['dark:text-text-secondary-dark/60', true],
        ['dark:text-text-secondary-dark/80', false],
        ['dark:text-text-secondary-dark', false],
        ['dark:text-text-muted-dark', false],
    ])('%s is too faint: %s', (name, isFaded) => {
        expect(name.match(FADED) !== null).toBe(isFaded);
    });

    it('is never faded, take `dark:text-text-secondary-dark` instead', () => {
        const faded = sourceFiles().flatMap(fadedIn);
        expect(faded.sort()).toEqual(Object.keys(NOT_READ).sort());
    });
});
