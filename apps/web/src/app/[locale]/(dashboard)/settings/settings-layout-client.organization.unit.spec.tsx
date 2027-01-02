import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ pathname: '/settings' }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({
    usePathname: () => nav.pathname,
    Link: ({
        href,
        children,
        className,
    }: {
        href: string;
        children: ReactNode;
        className: string;
    }) => (
        <a href={href} className={className}>
            {children}
        </a>
    ),
}));
vi.mock('@/lib/utils/plugin-category-icons', () => ({ getCategoryIcon: () => () => null }));

import { SettingsLayoutClient } from './settings-layout-client';

/** Inside an Organization the settings menu did not show which page is open. */
function openEntries(pathname: string): (string | null)[] {
    nav.pathname = pathname;
    render(<SettingsLayoutClient settingsMenu={null}>page</SettingsLayoutClient>);
    const links = screen.getAllByRole('link');
    const open = links.filter((link) => link.classList.contains('bg-surface-secondary'));
    return open.map((link) => link.getAttribute('href'));
}

describe('SettingsLayoutClient: the entry of the open page', () => {
    afterEach(cleanup);

    it('is marked in the personal workspace', () => {
        expect(openEntries('/settings/preferences')).toEqual(['/settings/preferences']);
    });

    it('is marked inside an Organization', () => {
        expect(openEntries('/org/balcony-club/settings/preferences')).toEqual([
            '/settings/preferences',
        ]);
    });
});
