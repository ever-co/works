import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { UsageCreditsSettings } from './UsageCreditsSettings';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    usePathname: () => '/settings/usage',
}));

describe('Settings, Usage on a German page', () => {
    it('names the months in German in the list, also in the hint of the export', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <UsageCreditsSettings
                    initialPeriod="2026-03"
                    initialTotals={null}
                    initialByDay={null}
                    initialByModel={null}
                    initialByAgent={null}
                    initialByWork={null}
                    accountWide={null}
                />
            </NextIntlClientProvider>,
        );
        expect(screen.getByRole('option', { name: 'März 2026' })).toBeInTheDocument();
        expect(screen.getByTestId('usage-export-csv').title).toContain('März 2026');
    });

    it.each([
        ['2026-03', 'März 2026'],
        ['7d', '7 T'],
    ] as const)('names the period %s in the note as its choice does', (period, name) => {
        const totals = {
            status: 'success',
            period,
            from: '2026-03-01T00:00:00.000Z',
            to: '2026-03-08T00:00:00.000Z',
            balanceCredits: 100,
            creditsConsumed: 0,
            creditsAdded: 0,
            spendCents: 0,
            tasksCompleted: 0,
            worksActive: 0,
            agentRuns: 0,
        };
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <UsageCreditsSettings
                    initialPeriod={period}
                    initialTotals={totals}
                    initialByDay={null}
                    initialByModel={null}
                    initialByAgent={null}
                    initialByWork={null}
                    accountWide={null}
                />
            </NextIntlClientProvider>,
        );
        expect(screen.getByText(`Angezeigter Zeitraum: ${name}`)).toBeInTheDocument();
    });

    it('writes in German what the credits are worth', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <UsageCreditsSettings
                    initialPeriod="2026-03"
                    initialTotals={null}
                    initialByDay={null}
                    initialByModel={null}
                    initialByAgent={null}
                    initialByWork={null}
                    accountWide={null}
                    pricing={{
                        status: 'success',
                        creditsPerDollar: 100,
                        marginPercent: 0,
                        dailyFreeCredits: 0,
                        packs: [],
                        payg: {
                            tiers: [],
                            invoiceThresholdCents: 0,
                            defaultMonthlyCapCredits: 0,
                            maxMonthlyCapCredits: 0,
                        },
                    }}
                />
            </NextIntlClientProvider>,
        );
        expect(screen.getByTestId('usage-pricing-note')).toHaveTextContent('100 Credits = 1 $ an');
    });
});
