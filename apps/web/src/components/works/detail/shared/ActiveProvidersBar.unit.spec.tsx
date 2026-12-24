import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ActiveProvidersBar } from './ActiveProvidersBar';

const PROVIDERS = [
    { category: 'Pipeline', id: 'agent', name: 'Managed agent', source: 'default' as const },
];

function renderBar(locale: string, sessionBudget: number | null) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <ActiveProvidersBar providers={PROVIDERS} sessionBudget={sessionBudget} />
        </NextIntlClientProvider>,
    );
}

describe('ActiveProvidersBar', () => {
    afterEach(cleanup);

    it('shows what a session of the next run may cost', () => {
        renderBar('en', 15);
        expect(screen.getByText('Budget per session: $15.00')).toBeInTheDocument();
    });

    it('writes the budget the way the page writes money', () => {
        renderBar('de', 2.5);
        expect(screen.getByText('Budget pro Sitzung: 2,50 $')).toBeInTheDocument();
    });

    it('says nothing about a budget when none is stored', () => {
        renderBar('en', null);
        expect(screen.queryByText(/Budget/)).not.toBeInTheDocument();
    });
});
