import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/app/actions/account-deletion', () => ({
    deleteMyAccount: vi.fn(),
    getMyAccountDeletionPreview: vi.fn(async () => ({ success: false, error: 'offline' })),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DangerZone } from './DangerZone';

const DATA_PAGE = '/settings/data';

function openDangerZone() {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <DangerZone user={{ id: 'u-1', email: 'marie@example.com' }} />
        </NextIntlClientProvider>,
    );
}

describe('the data export in the Danger Zone', () => {
    it('leads to the page that exports the data', () => {
        openDangerZone();

        const link = screen.getByRole('link', { name: 'Export data' });
        expect(link.getAttribute('href')).toBe(DATA_PAGE);
    });

    it('offers a copy once more before the account is deleted', async () => {
        openDangerZone();
        fireEvent.click(screen.getByTestId('danger-zone-delete-open'));

        const link = await screen.findByRole('link', { name: 'Export your data' });
        expect(link.getAttribute('href')).toBe(DATA_PAGE);
    });

    it.each(localeNames())('does not announce the export as a future one in %s', (locale) => {
        const { dashboard } = localeMessages(locale);
        const { action } = dashboard.dangerZone.export;
        const { exportTitle } = dashboard.settings.data;

        expect(action).not.toMatch(/[(（]/);
        // Named like the export it leads to, so no other notice can hide in it either.
        expect(action.toLowerCase()).toBe(exportTitle.toLowerCase());
    });
});
