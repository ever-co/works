import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { BudgetsUsageClient } from '@/app/[locale]/(dashboard)/works/[id]/settings/budgets-usage/budgets-usage-client';
import AdminUsagePage from '@/app/[locale]/(dashboard)/admin/usage/page';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { BudgetSummarySection } from './BudgetSummarySection';

const { SUMMARY } = vi.hoisted(() => ({
    /** What the API answers: the period in UTC, with its name in English. */
    SUMMARY: {
        workId: 'work-1',
        periodStart: '2026-12-01T00:00:00.000Z',
        periodEnd: '2027-01-01T00:00:00.000Z',
        periodLabel: 'December 2026',
        currency: 'usd',
        totalSpendCents: 1500,
        perPlugin: [],
        globalBudget: null,
    },
}));

vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    return {
        getLocale: () => Promise.resolve('de'),
        getTranslations: (namespace: 'dashboard.adminUsage') =>
            Promise.resolve(
                createTranslator({ locale: 'de', messages: localeMessages('de'), namespace }),
            ),
    };
});
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/lib/api/budgets', () => ({
    budgetsAPI: {
        getSummary: () => Promise.resolve(SUMMARY),
        getTrend: () => Promise.resolve({ buckets: [] }),
    },
    adminUsageAPI: { list: () => Promise.resolve({ ...SUMMARY, rows: [] }) },
}));
vi.mock('@/lib/api', () => ({ authAPI: { getProfile: () => Promise.resolve(null) } }));
vi.mock('@/app/actions/dashboard/budgets', () => ({}));

function renderInGerman(node: ReactNode) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe('the month of a budget period on a German page, also west of UTC', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('is named in German on the overview of a Work', async () => {
        vi.stubEnv('TZ', 'America/New_York');
        renderInGerman(await BudgetSummarySection({ workId: 'work-1' }));
        expect(screen.getAllByText(/Dezember 2026/)).toHaveLength(2);
        expect(screen.getByText('Ausgaben im Dezember 2026')).toBeInTheDocument();
    });

    it('is named in German on the budget settings of a Work', () => {
        vi.stubEnv('TZ', 'America/New_York');
        const { container } = renderInGerman(
            <BudgetsUsageClient
                workId="work-1"
                initialSummary={SUMMARY}
                initialBudgets={[]}
                availablePlugins={[]}
            />,
        );
        expect(container).toHaveTextContent('Dezember 2026');
        expect(container).not.toHaveTextContent('December');
    });

    it('is named in German on the usage page of the platform', async () => {
        vi.stubEnv('TZ', 'America/New_York');
        const { container } = renderInGerman(await AdminUsagePage());
        expect(container).toHaveTextContent('Dezember 2026');
    });
});
