import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from './locale-messages';

const { axis } = vi.hoisted(() => ({
    axis: { label: (_cents: number): string => '', width: 0 as number | string },
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('recharts', () => ({
    Bar: () => null,
    BarChart: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Tooltip: () => null,
    XAxis: () => null,
    YAxis: (props: { tickFormatter: (cents: number) => string; width: number | string }) => {
        axis.label = props.tickFormatter;
        axis.width = props.width;
        return null;
    },
}));

import { BudgetSummaryCard } from '@/components/budgets/BudgetSummaryCard';
import { BudgetOverviewCard } from '@/components/dashboard/BudgetOverviewCard';
import { SpendTrendCard } from '@/components/dashboard/SpendTrendCard';
import { StatsOverview } from '@/components/dashboard/StatsOverview';
import { TopPluginsCard } from '@/components/dashboard/TopPluginsCard';
import { CostsByModelList } from '@/components/settings/costs/CostsByModelList';
import { CostsDailyStackedChart } from '@/components/settings/costs/CostsDailyStackedChart';
import { UsageByDayChart } from '@/components/settings/usage/UsageByDayChart';

const SOURCE_DIR = resolve(process.cwd(), 'src');

/** Money written by hand is American on every page. `lib/utils/money.ts` writes it. */
const MONEY_BY_HAND: readonly RegExp[] = [
    /style: *'currency'/g,
    /`<?\$\$\{/g,
    />\s*\$\{\(/g,
    /\b(?:formatFleetCloudMoney|formatFleetUsageCents)\b/g,
];

const ALLOWED: Readonly<Record<string, string>> = {
    'lib/utils/money.ts': 'the one place that writes money',
    'lib/ai/tools/reports.ts': 'written for the model, with English labels',
    'components/works/detail/history/HistoryTable.tsx': 'a column that is switched off',
};

const DAYS = [{ day: '2026-05-01', costCents: 140_000 }];
const USAGE_ROWS = [{ key: '2026-05-01', label: '2026-05-01', units: 1, costCents: 140_000 }];
const COSTS_CHART = {
    series: [{ key: 'a1', label: 'Garden researcher', costCents: 140_000 }],
    days: [{ day: '2026-05-01', totalCostCents: 140_000, costs: { a1: 140_000 } }],
    emptyLabel: '',
    otherLabel: '',
    unattributedLabel: '',
    unknownAgentLabel: '',
};

function pageSources(): string[] {
    return readdirSync(SOURCE_DIR, { recursive: true, encoding: 'utf8' })
        .map((name) => name.replaceAll('\\', '/'))
        .filter((name) => /\.tsx?$/.test(name))
        .filter((name) => !name.includes('.spec.') && !name.includes('__tests__/'));
}

function moneyByHand(path: string): string[] {
    const text = readFileSync(join(SOURCE_DIR, path), 'utf8');
    return MONEY_BY_HAND.flatMap((pattern) => [...text.matchAll(pattern)]).map((match) => {
        const line = text.slice(0, match.index).split('\n').length;
        return `${path}:${line} ${match[0]}`;
    });
}

function renderIn(locale: string, content: ReactNode) {
    return render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            {content}
        </NextIntlClientProvider>,
    );
}

describe('money in the language of the page', () => {
    it('is never written by hand', () => {
        const findings = pageSources()
            .filter((path) => !(path in ALLOWED))
            .flatMap(moneyByHand);
        expect(findings).toEqual([]);
    }, 120_000);

    it.each([
        ['en', '$1,234.50', '$5,000.00'],
        ['de', '1.234,50 $', '5.000,00 $'],
    ])('on the budget cards in %s', (locale, spent, cap) => {
        const { container } = renderIn(
            locale,
            <BudgetSummaryCard
                summary={{
                    ownerType: 'mission',
                    ownerId: 'm1',
                    periodStart: '2026-05-01T00:00:00.000Z',
                    periodEnd: '2026-06-01T00:00:00.000Z',
                    currentSpendCents: 123_450,
                    capCents: 500_000,
                    currency: 'usd',
                    percentUsed: 25,
                    allowOverage: true,
                    blocked: false,
                }}
            />,
        );
        expect(container).toHaveTextContent(spent);
        expect(container).toHaveTextContent(cap);
    });

    it('on the cards of the dashboard, in the currency of the account', () => {
        const { container } = renderIn(
            'de',
            <>
                <BudgetOverviewCard
                    totalSpendCents={2_575}
                    currency="eur"
                    periodLabel="Mai 2026"
                    globalBudget={null}
                />
                <TopPluginsCard
                    perPlugin={[
                        { pluginId: 'openai', capability: 'ai', units: 100, costCents: 1_250 },
                    ]}
                    currency="usd"
                />
                <StatsOverview monthSpendCents={4_200} />
            </>,
        );
        expect(container).toHaveTextContent('25,75 €');
        expect(container).toHaveTextContent('12,50 $');
        expect(container).toHaveTextContent('42 $');
    });

    it('on the axis of a chart, in whole amounts', () => {
        renderIn(
            'de',
            <SpendTrendCard
                buckets={[{ day: '2026-05-01', costCents: 1_240 }]}
                currency="usd"
                periodLabel="Mai 2026"
            />,
        );
        expect(axis.label(1_200)).toBe('12\u00a0$');
    });

    it.each([
        ['the dashboard', <SpendTrendCard key="a" buckets={DAYS} currency="usd" periodLabel="" />],
        ['Usage', <UsageByDayChart key="b" rows={USAGE_ROWS} emptyLabel="" />],
        ['Costs', <CostsDailyStackedChart key="c" {...COSTS_CHART} />],
    ])('has room for the whole amount beside the chart of %s', (_name, chart) => {
        axis.width = 0;
        renderIn('de', chart);
        // A fixed width cut the first digits off: 1,400 dollars read "400".
        expect(axis.width).toBe('auto');
    });

    it('on the costs of each model', () => {
        renderIn(
            'de',
            <CostsByModelList
                rows={[{ modelId: 'm-1', units: 10, costCents: 1_250, sharePercent: 100 }]}
                totalCostCents={123_450}
                emptyLabel=""
                noModelLabel=""
                formatUnits={String}
                formatTotal={(total) => `Summe: ${total}`}
            />,
        );
        expect(screen.getByText(/^Summe/)).toHaveTextContent('Summe: 1.234,50 $');
        expect(screen.getByText(/12,50/)).toHaveTextContent('12,50 $');
    });
});
