import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formatMoneyCents } from '@/lib/utils/money';
import { localeMessages, localeNames } from './locale-messages';

const { axis } = vi.hoisted(() => ({
    axis: { label: (_cents: number): string => '' },
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/app/actions/settings/fleet', () => ({
    getFleetCostCeilingAction: () => new Promise(() => {}),
    setFleetCostCeilingAction: vi.fn(),
}));
vi.mock('recharts', () => ({
    Bar: () => null,
    BarChart: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Tooltip: () => null,
    XAxis: () => null,
    YAxis: ({ tickFormatter }: { tickFormatter: (cents: number) => string }) => {
        axis.label = tickFormatter;
        return null;
    },
}));

import { BudgetSummaryCard } from '@/components/budgets/BudgetSummaryCard';
import { BudgetOverviewCard } from '@/components/dashboard/BudgetOverviewCard';
import { LicenceNoticeText } from '@/components/dashboard/LicenceNoticeText';
import { SpendTrendCard } from '@/components/dashboard/SpendTrendCard';
import { StatsOverview } from '@/components/dashboard/StatsOverview';
import { TopPluginsCard } from '@/components/dashboard/TopPluginsCard';
import { CostsByModelList } from '@/components/settings/costs/CostsByModelList';
import { FleetCostCeiling } from '@/components/settings/FleetCostCeiling';

const SOURCE_DIR = resolve(process.cwd(), 'src');
const MESSAGES_DIR = resolve(process.cwd(), 'messages');

/** Money written by hand is American on every page. `lib/utils/money.ts` writes it. */
const MONEY_BY_HAND: readonly RegExp[] = [
    /style: *'currency'/g,
    /`<?\$\$\{/g,
    />\s*\$\{\(/g,
    /\b(?:formatFleetCloudMoney|formatFleetUsageCents)\b/g,
];

/** An amount inside a text: "$5", "5 $", "US$ {price}", "100 000 USD". */
const MONEY_IN_A_TEXT = /\$\s?[\d{]|[\d}]\s?(?:\$|USD\b)/;

const ALLOWED: Readonly<Record<string, string>> = {
    'lib/utils/money.ts': 'the one place that writes money',
    'lib/ai/tools/reports.ts': 'written for the model, with English labels',
    'components/works/detail/history/HistoryTable.tsx': 'a column that is switched off',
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

    it.each(localeNames())('is never written by hand in a text in %s', (locale) => {
        const bundle = readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8');
        const findings = bundle.split('\n').filter((line) => MONEY_IN_A_TEXT.test(line));
        expect(findings).toEqual([]);
    });

    it.each(localeNames())('has the plain dollar sign in %s', (locale) => {
        const amount = formatMoneyCents(123_450, 'usd', locale);
        const letters = amount.replace(/[^A-Z$]/g, '');
        expect(letters).toBe('$');
    });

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

    it.each([
        ['en', '$5 per member per month'],
        ['de', '5 $ pro Mitglied und Monat'],
        ['uk', '5 $ за учасника на місяць'],
    ])('in the notice about the licence in %s', (locale, text) => {
        const { container } = renderIn(
            locale,
            <LicenceNoticeText
                notice={{
                    kind: 'over_licence',
                    used: 27,
                    covered: 25,
                    gap: 2,
                    pricePerMemberUsd: 5,
                }}
            />,
        );
        expect(container).toHaveTextContent(text);
    });

    it('in the hint of the cost ceiling', () => {
        const { container } = renderIn('de', <FleetCostCeiling />);
        expect(container).toHaveTextContent('höchstens 100.000 $ pro Tag');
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
