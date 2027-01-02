import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('@/app/actions/dashboard/oauth', () => ({ connectOAuthProvider: vi.fn() }));

import { GitProviderSelector } from './git-provider-selector';
import type { ProviderWithConnection } from './page';

const GITHUB_NOT_CONNECTED = [
    { provider: { id: 'github', name: 'GitHub' }, connectionInfo: null },
] as unknown as ProviderWithConnection[];

function renderIn(locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <GitProviderSelector
                providers={GITHUB_NOT_CONNECTED}
                selectedProviderId="github"
                onSelect={vi.fn()}
                compact
            />
        </NextIntlClientProvider>,
    );
}

describe('GitProviderSelector: the name on the Connect button', () => {
    afterEach(cleanup);

    it.each([
        ['en', 'Connect GitHub'],
        ['de', 'GitHub verbinden'],
        ['ja', 'GitHub に接続'],
        ['fr', 'Connecter GitHub'],
    ])('stands where the language puts it in %s', (locale, label) => {
        renderIn(locale);

        expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    });
});
