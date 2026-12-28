import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetNodeHealthHistory } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/time-zone/PageTimeZone', () => ({ usePageTimeZone: () => 'Asia/Tokyo' }));

const POINT_AT = '2026-10-21T09:00:00.000Z';

vi.mock('recharts', () => ({
    ResponsiveContainer: ({ children }: { children: ReactNode }) => <>{children}</>,
    LineChart: ({ children, margin }: { children: ReactNode; margin: { left: number } }) => (
        <div data-testid="plot" data-left={margin.left}>
            {children}
        </div>
    ),
    YAxis: ({ width, tick }: { width: number; tick: { style?: { fontSize: number } } }) => (
        <div
            data-testid="percent-axis"
            data-width={width}
            data-measured-size={tick.style?.fontSize}
        />
    ),
    XAxis: ({ tickFormatter }: { tickFormatter: (at: string) => string }) => (
        <div data-testid="time-axis">{tickFormatter(POINT_AT)}</div>
    ),
    CartesianGrid: () => null,
    Line: () => null,
    Tooltip: ({ labelFormatter }: { labelFormatter: (at: string) => string }) => (
        <div data-testid="tooltip-label">{labelFormatter(POINT_AT)}</div>
    ),
}));

import { HealthHistoryChart } from './overview/HealthHistoryChart';

/** Room for "100 %", as German writes it, at the 10px of the axis, with the gap to the plot. */
const ROOM_FOR_LONGEST_LABEL = 40;

function renderChart() {
    const history = {
        nodeId: 'n1',
        range: '1h',
        disabled: false,
        resolution: 'raw',
        from: POINT_AT,
        to: '2026-10-21T10:00:00.000Z',
        bucketMs: 60_000,
        points: [{ at: POINT_AT, cpu: 40, mem: 50, disk: 60 }],
    } as unknown as FleetNodeHealthHistory;
    render(
        <HealthHistoryChart
            nodeName="Studio desk"
            range="1h"
            onRangeChange={vi.fn()}
            visible={{ cpu: true, mem: true, disk: true }}
            onToggle={vi.fn()}
            status="ready"
            history={history}
        />,
    );
}

describe('HealthHistoryChart axis', () => {
    it('leaves enough room for the longest percent label', () => {
        renderChart();

        const left = Number(screen.getByTestId('plot').dataset.left);
        const axis = screen.getByTestId('percent-axis');
        const width = Number(axis.dataset.width);
        expect(left + width).toBeGreaterThanOrEqual(ROOM_FOR_LONGEST_LABEL);
        expect(axis.dataset.measuredSize).toBe('10');
    });

    it('writes the times below the plot and in the tooltip in the time zone of the page', () => {
        renderChart();

        expect(screen.getByTestId('time-axis')).toHaveTextContent('18:00');
        expect(screen.getByTestId('tooltip-label')).toHaveTextContent('18:00');
    });
});
