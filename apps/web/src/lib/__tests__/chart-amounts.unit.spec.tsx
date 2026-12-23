import { cloneElement, type ReactElement } from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface ChartSize {
    width: number;
    height: number;
}

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('recharts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('recharts')>()),
    ResponsiveContainer: ({ children }: { children: ReactElement<ChartSize> }) =>
        cloneElement(children, { width: 340, height: 200 }),
}));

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
describe.each(CHARTS)('the amounts beside the daily chart of %s', (_name, chart) => {
    beforeEach(() => {
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: Element,
        ) {
            return new DOMRect(0, 0, textWidth(this), 10);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([
        ['two digits', 4_000, /^\$\d{2}$/],
        ['four digits', 140_000, /^\$\d{4}$/],
        ['five digits', 1_400_000, /^\$\d{5}$/],
    ])('show all of %s', (_digits, costCents, highest) => {
        const amounts = amountsBeside(chart(costCents));

        expect(amounts.some((amount) => highest.test(amount.text))).toBe(true);
        for (const amount of amounts) {
            expect(amount.room, amount.text).toBeGreaterThanOrEqual(amount.width);
        }
    });
});
