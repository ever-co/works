import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cloneElement, type ReactElement } from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface ChartSize {
    width: number;
    height: number;
}

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('recharts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('recharts')>()),
    ResponsiveContainer: ({ children }: { children: ReactElement<ChartSize> }) =>
        cloneElement(children, { width: 340, height: 200 }),
}));

import { CostsDailyStackedChart } from '@/components/settings/costs/CostsDailyStackedChart';

const GLOBALS_CSS = resolve(process.cwd(), 'src/app/[locale]/globals.css');
/** What a browser reads from the attribute itself. jsdom does not. */
const ATTRIBUTE_RULE = "[text-anchor='end'] { text-anchor: end; }";
/** The rules for charts only: jsdom cannot read the Tailwind syntax of the whole file. */
const CHART_RULES = /\[dir='rtl'\] \.recharts-[^{}]*\{[^{}]*\}/g;

let styles: HTMLStyleElement;

beforeEach(() => {
    const rules = readFileSync(GLOBALS_CSS, 'utf8').match(CHART_RULES) ?? [];
    styles = document.createElement('style');
    styles.textContent = [ATTRIBUTE_RULE, ...rules].join('\n');
    document.head.append(styles);
});

afterEach(() => {
    styles.remove();
});

function renderChart(dir: 'ltr' | 'rtl'): HTMLElement {
    const { container } = render(
        <div dir={dir}>
            <CostsDailyStackedChart
                series={[{ key: 'a1', label: 'Garden researcher', costCents: 140_000 }]}
                days={[{ day: '2026-05-01', totalCostCents: 140_000, costs: { a1: 140_000 } }]}
                emptyLabel=""
                otherLabel=""
                unattributedLabel=""
                unknownAgentLabel=""
            />
        </div>,
    );
    return container;
}

function amountBeside(container: HTMLElement): SVGTextElement {
    const amount = container.querySelector<SVGTextElement>('.recharts-yAxis-tick-labels text');
    expect(amount).toHaveAttribute('text-anchor', 'end');
    return amount!;
}

function legendSquare(container: HTMLElement): SVGElement {
    return container.querySelector<SVGElement>('.recharts-legend-item svg')!;
}

/** `end` is the left edge of a text in a right-to-left page, so an amount ran into the first bar. */
describe('the texts of a chart', () => {
    it('end where the bars begin in a right-to-left page', () => {
        const container = renderChart('rtl');

        const amount = getComputedStyle(amountBeside(container));
        expect(amount.getPropertyValue('text-anchor')).toBe('start');
    });

    it('keep the square of the legend apart from its name in a right-to-left page', () => {
        const container = renderChart('rtl');

        const square = getComputedStyle(legendSquare(container));
        expect(square.getPropertyValue('margin-inline')).toBe('0px 4px');
    });

    it('stay as they are in a left-to-right page', () => {
        const container = renderChart('ltr');

        const amount = getComputedStyle(amountBeside(container));
        const square = getComputedStyle(legendSquare(container));
        expect(amount.getPropertyValue('text-anchor')).toBe('end');
        expect(square.getPropertyValue('margin-inline')).toBe('0px 4px');
    });
});
