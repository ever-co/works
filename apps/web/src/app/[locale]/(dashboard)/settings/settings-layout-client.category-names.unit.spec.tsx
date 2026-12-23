import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { SettingsMenuResponse } from '@/lib/api/plugins';

vi.mock('@/i18n/navigation', () => ({
    usePathname: () => '/settings',
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

import { SettingsLayoutClient } from './settings-layout-client';

/** The menu as the API sends it: each category with the English name the API builds. */
const settingsMenu: SettingsMenuResponse = {
    categories: [
        { category: 'database', label: 'Database', plugins: [] },
        { category: 'deployment', label: 'Deployment', plugins: [] },
        { category: 'git-provider', label: 'Git Providers', plugins: [] },
        { category: 'pipeline', label: 'Pipeline', plugins: [] },
    ],
};

function renderMenu(locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <SettingsLayoutClient settingsMenu={settingsMenu}>
                <div />
            </SettingsLayoutClient>
        </NextIntlClientProvider>,
    );
}

function categoryLink(category: string): HTMLElement {
    const link = document.querySelector<HTMLElement>(`a[href="/settings/plugins/${category}"]`);
    if (!link) {
        throw new Error(`No menu entry for ${category}`);
    }
    return link;
}

describe('Settings menu plugin categories', () => {
    it('names each category in the page language', () => {
        renderMenu('ru');

        expect(categoryLink('database')).toHaveTextContent('Базы данных');
        expect(categoryLink('deployment')).toHaveTextContent('Развертывание');
        expect(categoryLink('git-provider')).toHaveTextContent('Провайдеры Git');
        expect(categoryLink('pipeline')).toHaveTextContent('Пайплайн');
        expect(screen.queryByText('Database')).not.toBeInTheDocument();
    });
});
