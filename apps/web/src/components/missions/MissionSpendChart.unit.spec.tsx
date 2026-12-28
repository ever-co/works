import { cloneElement, type ReactElement } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

interface ChartSize {
    width: number;
    height: number;
}

vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('recharts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('recharts')>()),
    ResponsiveContainer: ({ children }: { children: ReactElement<ChartSize> }) =>
        cloneElement(children, { width: 300, height: 128 }),
}));

import { MissionSpendChart, type SpendMonth } from './MissionSpendChart';

const NAMES = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function drawn(spends: number[], capCents: number | null): HTMLElement {
    const months: SpendMonth[] = NAMES.map((shortName, index) => ({
        month: `2026-${String(index + 7).padStart(2, '0')}`,
        shortName,
        fullName: `${shortName} 2026`,
        spendCents: spends[index],
    }));
    const { container } = render(
        <MissionSpendChart months={months} capCents={capCents} currency="usd" spendLabel="Spend" />,
    );
    return container;
}

function texts(container: HTMLElement, selector: string): string[] {
    return [...container.querySelectorAll(selector)].map((label) => label.textContent ?? '');
}

const monthNames = (chart: HTMLElement) => texts(chart, '.recharts-xAxis-tick-labels text');
const amounts = (chart: HTMLElement) => texts(chart, '.recharts-yAxis-tick-labels text');

describe('MissionSpendChart', () => {
    it('names every month and keeps the cents of small amounts apart', () => {
        const chart = drawn([0, 20, 40, 0, 10, 5], null);

        expect(monthNames(chart)).toEqual(NAMES);
        expect(new Set(amounts(chart)).size).toBe(amounts(chart).length);
        expect(amounts(chart)[0]).toBe('$0.00');
        expect(chart.querySelector('.recharts-reference-line')).toBeNull();
    });

    it('draws the cap inside the chart even when no month came near it', () => {
        const chart = drawn([0, 1_000, 0, 0, 0, 500], 50_000);

        expect(chart.querySelector('.recharts-reference-line line')).toBeTruthy();
        expect(amounts(chart).at(-1)).toBe('$500');
    });

    it('is left out for a screen reader and takes no keyboard focus', () => {
        const chart = drawn([0, 1_000, 0, 0, 0, 500], null);

        expect(chart.firstElementChild).toHaveAttribute('aria-hidden', 'true');
        expect(chart.querySelector('[tabindex="0"]')).toBeNull();
    });
});
