import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Inside an Organization the address of every page starts with `/org/<slug>`. Code that compares
 * the whole address with `/works` or `/settings` works in the personal workspace only: the Work
 * switcher was missing and no menu entry was marked. `withoutWorkspacePrefix` takes the
 * Organization off first.
 */
const SOURCE = join(__dirname, '../..');

const NAME = String.raw`\b[pP]ath[nN]ame\b`;
const COMPARES_START = new RegExp(
    [
        String.raw`${NAME}\??\.(?:startsWith|match)\(`,
        String.raw`${NAME}\s*[!=]==\s*(?:['"\x60]/|ROUTES\.)`,
        String.raw`\.(?:test|exec)\(\s*${NAME}`,
        String.raw`${NAME}\??\.includes\(\s*['"\x60]/[\w-]+['"\x60]`,
        String.raw`\b(?:getWorkIdFromPath|getWorkPart|isWorkDetailPath|replaceWorkIdInPath)\(\s*${NAME}`,
    ].join('|'),
);
const KNOWS_ORGANIZATIONS = /\b(?:withoutWorkspacePrefix|parseWorkspacePath)\b/;

/** What may read the address as it is, with the reason. */
const STAYS: Record<string, string> = {
    'components/command-palette/registry/screens.ts':
        'The search palette gives it the page without the Organization.',
    'lib/auth/ever-id-start.ts': 'It refuses the address of another site.',
    'lib/forwarded-action.ts': 'It looks for the locale Next puts in front of a forwarded action.',
    'lib/utils/work-route.ts': 'Its callers take the Organization off, which this check sees to.',
};

function missesOrganizations(text: string): boolean {
    return COMPARES_START.test(text) && !KNOWS_ORGANIZATIONS.test(text);
}

function sourceFiles(): string[] {
    return readdirSync(SOURCE, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
        .map((entry) => relative(SOURCE, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((file) => !/\.spec\.|__tests__/.test(file));
}

describe('the address of a page inside an Organization', () => {
    it.each([
        'const onSavePage = pathname === ROUTES.SAVE_ACCOUNT;',
        "return pathname === href || pathname.startsWith(href + '/');",
        "const isHome = pathname !== '/';",
        'const currentWorkId = getWorkIdFromPath(pathname);',
        'const match = WORK_PAGE.exec(pathname);',
        "isActive: pathname.includes('/deploy'),",
    ])('finds a comparison that forgets it: %s', (line) => {
        expect(missesOrganizations(line)).toBe(true);
        expect(missesOrganizations(`withoutWorkspacePrefix(usePathname()); ${line}`)).toBe(false);
    });

    it.each([
        'if (lastPathname.current === pathname) return;',
        'const next = `${pathname}?tab=1`;',
    ])('leaves other uses alone: %s', (line) => {
        expect(missesOrganizations(line)).toBe(false);
    });

    it('is taken off wherever the start of an address is compared', () => {
        const missing = sourceFiles().filter((file) =>
            missesOrganizations(readFileSync(join(SOURCE, file), 'utf8')),
        );

        expect(missing.sort()).toEqual(Object.keys(STAYS).sort());
    }, 120_000);
});
