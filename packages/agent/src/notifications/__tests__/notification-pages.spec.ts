import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PLUGIN_CATEGORIES } from '@ever-works/plugin';
import { ACCOUNT_BUDGET_SETTINGS_PATH } from '../../budgets/budget-exceeded.exception';
import * as notificationPaths from '../notification-paths';

const PAGES = resolve(__dirname, '../../../../../apps/web/src/app/[locale]');
const SERVICE = readFileSync(resolve(__dirname, '../notification.service.ts'), 'utf8');

const PLUGIN_CATEGORY_PAGE = '/settings/plugins/';

/** `actionUrl: '/x'`, `const actionUrl = '/x'` and `... : '/x'` of a choice between two. */
const FIXED_ADDRESS = /actionUrl\b[^\n]*?'(\/[^']*)'/g;

function foldersFor(folder: string, segment: string): string[] {
    const inGroups = readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith('('))
        .flatMap((group) => foldersFor(resolve(folder, group.name), segment));
    const direct = resolve(folder, segment);
    return existsSync(direct) ? [direct, ...inGroups] : inGroups;
}

function hasPage(address: string): boolean {
    const [path] = address.split(/[?#]/);
    if (path.startsWith(PLUGIN_CATEGORY_PAGE)) {
        const category = path.slice(PLUGIN_CATEGORY_PAGE.length);
        return (PLUGIN_CATEGORIES as readonly string[]).includes(category);
    }
    const segments = path.split('/').filter(Boolean);
    const folders = segments.reduce(
        (found, segment) => found.flatMap((folder) => foldersFor(folder, segment)),
        [PAGES],
    );
    return folders.some((folder) => existsSync(resolve(folder, 'page.tsx')));
}

describe('The button of a notification', () => {
    const written = [...SERVICE.matchAll(FIXED_ADDRESS)].map(([, address]) => address);
    const named = Object.values(notificationPaths);
    const addresses = new Set([...written, ...named, ACCOUNT_BUDGET_SETTINGS_PATH]);

    it('is found by this test at all', () => {
        expect(written).toEqual(expect.arrayContaining(['/settings/fleet', '/activity']));
        expect(hasPage('/settings/no-such-page')).toBe(false);
        expect(hasPage('/settings/plugins/git')).toBe(false);
    });

    it.each([...addresses])('opens a page that exists: %s', (address) => {
        expect(hasPage(address)).toBe(true);
    });
});
