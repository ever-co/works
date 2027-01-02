import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/app/actions/api-keys', () => ({}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));

import { ApiKeysSettings } from './ApiKeysSettings';

describe('the expiry of a new API key', () => {
    it.each([
        ['en', ['Never', '30 days', '90 days', '1 year']],
        ['de', ['Nie', '30 Tage', '90 Tage', '1 Jahr']],
        ['ru', ['Никогда', '30 дней', '90 дней', '1 год']],
    ])('is offered in the language of the page: %s', (locale, choices) => {
        const messages = localeMessages(locale);
        render(
            <NextIntlClientProvider locale={locale} messages={messages}>
                <ApiKeysSettings initialKeys={[]} />
            </NextIntlClientProvider>,
        );
        const { create, neverExpires } = messages.dashboard.settings.apiKeys;
        fireEvent.click(screen.getByRole('button', { name: create }));
        fireEvent.click(screen.getByRole('button', { name: neverExpires }));

        const options = screen.getAllByRole('option');
        expect(options.map((option) => option.textContent)).toEqual(choices);
        expect(options.map((option) => option.getAttribute('data-value'))).toEqual([
            '',
            '30',
            '90',
            '365',
        ]);
    });
});
