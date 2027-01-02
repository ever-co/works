import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ChartArtifact } from './types';

vi.mock('../ChatMarkdown', () => ({ ChatMarkdown: () => null }));

const drawTooltip = vi.hoisted(() => vi.fn());
vi.mock('recharts', () => {
    const Frame = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
    const Nothing = () => null;
    return {
        ResponsiveContainer: Frame,
        PieChart: Frame,
        BarChart: Frame,
        AreaChart: Frame,
        LineChart: Frame,
        Pie: Nothing,
        Cell: Nothing,
        Bar: Nothing,
        Area: Nothing,
        Line: Nothing,
        CartesianGrid: Nothing,
        XAxis: Nothing,
        YAxis: Nothing,
        Legend: Nothing,
        Tooltip: (props: unknown) => {
            drawTooltip(props);
            return null;
        },
    };
});

import { CanvasArtifactView } from './CanvasArtifactView';

const CHART_TYPES: ChartArtifact['chartType'][] = ['bar', 'line', 'area', 'pie'];

beforeEach(() => drawTooltip.mockClear());

it.each(CHART_TYPES)('names a value of a %s chart in light text on a dark box', (chartType) => {
    const artifact: ChartArtifact = {
        id: 'chart-1',
        kind: 'chart',
        title: 'Ideen nach Status',
        chartType,
        xKey: 'label',
        series: [{ key: 'count' }],
        data: [{ label: 'Verworfen', count: 1 }],
    };

    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <CanvasArtifactView artifact={artifact} />
        </NextIntlClientProvider>,
    );

    expect(drawTooltip).toHaveBeenCalledWith(
        expect.objectContaining({
            contentStyle: expect.objectContaining({ background: 'rgba(15, 23, 42, 0.9)' }),
            labelStyle: { color: '#cbd5e1' },
            itemStyle: { color: '#f1f5f9' },
        }),
    );
});
