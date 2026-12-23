import { cloneElement, type ReactElement } from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface ChartSize {
    width: number;
    height: number;
}

const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => page.locale,
}));
// The markdown of a chat answer plays no part in its charts.
vi.mock('@/components/ai/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
vi.mock('recharts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('recharts')>()),
    ResponsiveContainer: ({ children }: { children: ReactElement<ChartSize> }) =>
        cloneElement(children, { width: 340, height: 200 }),
}));

import { CanvasArtifactView } from '@/components/ai/canvas/CanvasArtifactView';
import type { ChartArtifact } from '@/components/ai/canvas/types';
import { SpendTrendCard } from '@/components/dashboard/SpendTrendCard';
import { CostsDailyStackedChart } from '@/components/settings/costs/CostsDailyStackedChart';
import { UsageByDayChart } from '@/components/settings/usage/UsageByDayChart';

const DAY = '2026-05-01';
const LETTER_WIDTH = 6;

function textWidth(element: Element): number {
    return (element.textContent ?? '').length * LETTER_WIDTH;
}

/** The labels beside the chart, each with the room between the edge of the chart and its last letter. */
function amountsBeside(chart: ReactElement) {
    const { container } = render(chart);
    const labels = container.querySelectorAll('.recharts-yAxis-tick-labels text');
    return [...labels].map((label) => ({
        text: label.textContent ?? '',
        width: textWidth(label),
        room: Number(label.getAttribute('x')),
    }));
}

const CHARTS: ReadonlyArray<[string, (costCents: number) => ReactElement]> = [
    [
        'the dashboard',
        (costCents) => (
            <SpendTrendCard
                buckets={[{ day: DAY, costCents }]}
                currency="usd"
                periodLabel="May 2026"
            />
        ),
    ],
    [
        'Usage',
        (costCents) => (
            <UsageByDayChart rows={[{ key: DAY, label: DAY, units: 1, costCents }]} emptyLabel="" />
        ),
    ],
    [
        'Costs',
        (costCents) => (
            <CostsDailyStackedChart
                series={[{ key: 'a1', label: 'Garden researcher', costCents }]}
                days={[{ day: DAY, totalCostCents: costCents, costs: { a1: costCents } }]}
                emptyLabel=""
                otherLabel=""
                unattributedLabel=""
                unknownAgentLabel=""
            />
        ),
    ],
];

/** A label that starts left of the chart loses its first digits: 1,400 dollars read "400". */
function expectAllDigits(amounts: ReturnType<typeof amountsBeside>, highest: RegExp) {
    expect(amounts.some((amount) => highest.test(amount.text))).toBe(true);
    for (const amount of amounts) {
        expect(amount.room, amount.text).toBeGreaterThanOrEqual(amount.width);
    }
}

beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
    ) {
        return new DOMRect(0, 0, textWidth(this), 10);
    });
});

afterEach(() => {
    page.locale = 'en';
    vi.restoreAllMocks();
});

describe.each(CHARTS)('the amounts beside the daily chart of %s', (_name, chart) => {
    it.each([
        ['two digits', 4_000, /^\$\d{2}$/],
        ['four digits', 140_000, /^\$\d,\d{3}$/],
        ['five digits', 1_400_000, /^\$\d{2},\d{3}$/],
    ])('show all of %s', (_digits, costCents, highest) => {
        expectAllDigits(amountsBeside(chart(costCents)), highest);
    });

    it('show all of five digits with the dollar sign behind them in German', () => {
        page.locale = 'de';
        expectAllDigits(amountsBeside(chart(1_400_000)), /^\d{2}\.\d{3}\u00a0\$$/);
    });
});

describe.each(['bar', 'line', 'area'] as const)(
    'the numbers beside a %s chart of the AI',
    (chartType) => {
        it('show all digits of a billion', () => {
            const artifact: ChartArtifact = {
                id: 'c1',
                kind: 'chart',
                title: 'Tokens',
                chartType,
                xKey: 'day',
                series: [{ key: 'tokens', label: 'Tokens' }],
                data: [
                    { day: '05-01', tokens: 900_000_000 },
                    { day: '05-02', tokens: 1_400_000_000 },
                ],
            };

            expectAllDigits(amountsBeside(<CanvasArtifactView artifact={artifact} />), /^\d{10}$/);
        });
    },
);
