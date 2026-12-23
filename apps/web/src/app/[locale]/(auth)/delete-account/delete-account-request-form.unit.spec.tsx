import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { DeleteAccountRequestForm } from './delete-account-request-form';

vi.mock('@/i18n/navigation', () => ({
    Link: 'a',
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/layout/AuthLayout', () => ({
    AuthLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }));

it('lets the long German button text take a second line on a phone', () => {
    const german = localeMessages('de');
    render(
        <NextIntlClientProvider locale="de" timeZone="UTC" messages={german}>
            <DeleteAccountRequestForm />
        </NextIntlClientProvider>,
    );
    const button = screen.getByRole('button', {
        name: german.auth.deleteAccount.request.form.submit,
    });

    expect(button).toHaveClass('whitespace-normal', 'h-auto');
});
