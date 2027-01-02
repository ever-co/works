import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ChartArtifact } from './types';

vi.mock('../ChatMarkdown', () => ({ ChatMarkdown: () => null }));

const drawPie = vi.hoisted(() => vi.fn());
vi.mock('recharts', async (original) => ({
    ...(await original<typeof import('recharts')>()),
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => children,
    PieChart: ({ children }: { children: React.ReactNode }) => children,
    Legend: () => null,
    Tooltip: () => null,
    Pie: ({ outerRadius }: { outerRadius: unknown }) => {
        drawPie(outerRadius);
        return null;
    },
}));

import { CanvasArtifactView } from './CanvasArtifactView';

const CHART_HEIGHT = 320;
const MARGIN = 5;
const LEGEND_LINE = 24;
/** The line from a slice to its number, and half the height of the number. */
const NUMBER_OUTSIDE = 28;

const pie: ChartArtifact = {
    id: 'pie-1',
    kind: 'chart',
    title: 'E-Mails nach Status',
    chartType: 'pie',
    xKey: 'label',
    series: [{ key: 'count' }],
    data: [{ label: 'Entwurf', count: 1 }],
};

function halfHeightBeside(legendLines: number): number {
    return (CHART_HEIGHT - 2 * MARGIN - legendLines * LEGEND_LINE) / 2;
}

describe('A pie with its legend', () => {
    it('leaves room for its numbers beside one to five lines of legend', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <CanvasArtifactView artifact={pie} />
            </NextIntlClientProvider>,
        );

        const radius = String(drawPie.mock.calls[0][0]);
        expect(radius).toMatch(/^\d+%$/);

        const share = Number.parseInt(radius, 10) / 100;
        for (const lines of [1, 2, 3, 4, 5]) {
            const free = halfHeightBeside(lines);
            expect(free * share + NUMBER_OUTSIDE).toBeLessThanOrEqual(free + MARGIN);
        }
        expect(halfHeightBeside(1) * share).toBeGreaterThan(100);
    });
});
