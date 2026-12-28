import type { ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreditsPricing } from '@/lib/api/credits.shared';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    useRouter: () => ({ refresh }),
}));

import { CreditPriceList } from './CreditPriceList';

const OLDER_API: CreditsPricing = {
    status: 'success',
    creditsPerDollar: 100,
    marginPercent: 20,
    dailyFreeCredits: 50,
    packs: [
        { id: 'small', priceCents: 1000, credits: 1000, currency: 'usd', label: 'Small' },
        { id: 'medium', priceCents: 5000, credits: 5500, currency: 'usd', label: 'Medium' },
    ],
    payg: {
        tiers: [
            { upTo: 5000, centsPerCredit: '1.00' },
            { upTo: null, centsPerCredit: '0.91' },
        ],
        invoiceThresholdCents: 5000,
        defaultMonthlyCapCredits: 10_000,
        maxMonthlyCapCredits: 100_000,
    },
};

function pricingWith(settlementMode: 'provider_cost' | 'price_list'): CreditsPricing {
    return {
        ...OLDER_API,
        pricebookVersion: 1,
        pricebookEffectiveFrom: '2026-09-14',
        settlementMode,
        priceList: {
            version: 1,
            effectiveFrom: '2026-09-14',
            creditsPerDollar: 100,
            versions: [1],
            settlementMode,
            entries: [
                {
                    key: 'search.query',
                    group: 'research',
                    basis: 'per-unit',
                    credits: 2,
                    unit: 'query',
                },
                {
                    key: 'ai.managed',
                    group: 'models',
                    basis: 'provider-cost',
                    credits: null,
                    unit: 'usage',
                },
                {
                    key: 'relay.messages',
                    group: 'hosting',
                    basis: 'per-unit',
                    credits: 1,
                    unit: 'batch',
                },
            ],
        },
    };
}

function renderPage(pricing: CreditsPricing | null, locale = 'en') {
    return render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <CreditPriceList pricing={pricing} />
        </NextIntlClientProvider>,
    );
}

function rowOf(name: string): HTMLElement {
    const row = screen.getByText(name).closest('li');
    if (!row) throw new Error(`No row for ${name}`);
    return row;
}

describe('the price list of the credits', () => {
    beforeEach(() => refresh.mockReset());

    it('calls the fixed prices a reference where runs are charged what the provider took', () => {
        renderPage(pricingWith('provider_cost'));

        expect(screen.getByTestId('price-list-reference')).toHaveTextContent('are a reference');
        expect(screen.queryByTestId('price-list-charged')).toBeNull();
        expect(screen.getByTestId('price-list-worth')).toHaveTextContent('100 credits = $1');
        expect(screen.getByTestId('price-list-worth')).toHaveTextContent('takes 120 credits');
        expect(screen.getByTestId('price-list-version')).toHaveTextContent(
            'Version 1, in effect since Sep 14, 2026',
        );
    });

    it('says the free credits are added every day, as the daily grant does', () => {
        renderPage(pricingWith('provider_cost'));

        const daily = screen.getByTestId('price-list-daily');
        expect(daily).toHaveTextContent('Free every day: 50 credits');
        expect(daily).toHaveTextContent('added to your balance every day and do not expire');
        expect(daily).not.toHaveTextContent('topped up');
    });

    it('says the fixed prices are charged where they are', () => {
        renderPage(pricingWith('price_list'));

        expect(screen.getByTestId('price-list-charged')).toHaveTextContent('what you are charged');
        expect(screen.queryByTestId('price-list-reference')).toBeNull();
    });

    it('shows a price for each kind of call and never a zero for one without a fixed price', () => {
        renderPage(pricingWith('provider_cost'));

        expect(rowOf('Web search')).toHaveTextContent('2 credits per search');
        expect(rowOf('Models provided by the platform')).toHaveTextContent(
            'What the provider charges',
        );
        expect(rowOf('relay.messages')).toHaveTextContent('1 credit batch');
        expect(screen.getByTestId('price-list-prices')).not.toHaveTextContent('0 credits');
    });

    it('finds a kind of call by its name and brings all of them back', () => {
        renderPage(pricingWith('provider_cost'));
        const search = screen.getByTestId('price-list-search');

        fireEvent.change(search, { target: { value: 'web' } });
        expect(screen.getAllByTestId('price-list-row')).toHaveLength(1);

        fireEvent.change(search, { target: { value: 'nothing like it' } });
        const noMatch = screen.getByTestId('price-list-no-match');
        fireEvent.click(within(noMatch).getByRole('button', { name: 'Clear search' }));
        expect(screen.getAllByTestId('price-list-row')).toHaveLength(3);
    });

    it('leaves out what an older API does not send', () => {
        renderPage(OLDER_API);

        expect(screen.queryByTestId('price-list-version')).toBeNull();
        expect(screen.queryByTestId('price-list-prices')).toBeNull();
        expect(screen.queryByTestId('price-list-reference')).toBeNull();
        expect(screen.getByTestId('price-list-packs')).toHaveTextContent('5,500 credits');
        expect(screen.getByTestId('price-list-payg')).toHaveTextContent('5,001+ credits');
    });

    it('says when the list could not be read and reads it again', () => {
        renderPage(null);

        const problem = screen.getByTestId('price-list-load-error');
        expect(problem).toHaveTextContent('The price list could not be loaded.');
        fireEvent.click(within(problem).getByRole('button', { name: 'Try again' }));
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('price-list-worth')).toBeNull();
    });

    it('offers nothing to buy', () => {
        renderPage(pricingWith('price_list'), 'de');

        expect(screen.queryAllByRole('button')).toHaveLength(0);
        expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Preisliste');
    });
});
