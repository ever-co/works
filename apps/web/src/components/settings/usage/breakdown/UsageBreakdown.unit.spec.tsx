import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { CostsBreakdown, CostsBreakdownRow, CostsByMeter } from '@/lib/api/costs.shared';
import en from '../../../../../messages/en.json';
import type { BreakdownSnapshot } from './breakdown.shared';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { UsageBreakdown } from './UsageBreakdown';

const MISSION = '3f0c1f7e-0b0a-4a55-9a55-0f4f2f6f0a11';
const WINDOW = { status: 'success', windowDays: 30, from: '2026-11-28', to: '2026-12-28' } as const;

function row(key: string | null, credits: number, costCents: number, sharePercent: number) {
    return { key, label: null, calls: 1, credits, costCents, sharePercent };
}

function breakdown(
    dimension: CostsBreakdown['dimension'],
    rows: CostsBreakdownRow[],
    overrides: Partial<CostsBreakdown> = {},
): CostsBreakdown {
    return {
        ...WINDOW,
        dimension,
        totalCredits: rows.reduce((sum, entry) => sum + entry.credits, 0),
        totalCostCents: rows.reduce((sum, entry) => sum + entry.costCents, 0),
        rows,
        foldedCount: 0,
        ...overrides,
    };
}

const BY_TOOL = breakdown(
    'tool',
    [row('search.query', 910, 910, 91), row('everything-else', 90, 90, 9)],
    { foldedCount: 2 },
);
const BY_MISSION = breakdown('mission', [
    { ...row(MISSION, 700, 700, 70), label: 'Weekly market scan' },
    row(null, 300, 300, 30),
]);
const NO_CALLS = { calls: 0, credits: 0, cachedCalls: 0, failedCalls: 0, unconfirmedCalls: 0 };
const BY_METER: CostsByMeter = {
    ...WINDOW,
    meters: [
        { ...NO_CALLS, meter: 'model', costCents: null },
        { ...NO_CALLS, meter: 'credits', calls: 12, credits: 1000, costCents: 1000 },
        { ...NO_CALLS, meter: 'addon', costCents: null },
    ],
    preMeterResidual: { calls: 4, costCents: 8400 },
};
const SNAPSHOT: BreakdownSnapshot = {
    byTool: BY_TOOL,
    byMission: BY_MISSION,
    byMeter: BY_METER,
};

const fetchMock = vi.fn();

function answer(body: unknown, ok = true) {
    return { ok, status: ok ? 200 : 500, json: async () => body };
}

function show(snapshot: Partial<BreakdownSnapshot> = {}) {
    render(
        <NextIntlClientProvider locale="en" messages={en}>
            <UsageBreakdown initialWindowDays={30} initialSnapshot={{ ...SNAPSHOT, ...snapshot }} />
        </NextIntlClientProvider>,
    );
}

const panel = (name: 'tool' | 'mission' | 'meter') =>
    within(screen.getByTestId(`breakdown-by-${name}`));
const names = (name: 'tool' | 'mission') =>
    panel(name)
        .getAllByTestId('breakdown-row')
        .map((entry) => within(entry).getByRole('rowheader').textContent);

describe('UsageBreakdown', () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('names the tools and Missions, and sums them up in the last row', () => {
        show();

        expect(names('tool')).toEqual(['Web search', 'Everything else']);
        expect(names('mission')).toEqual(['Weekly market scan', 'Not in a Mission']);
        expect(panel('tool').getByTestId('breakdown-total')).toHaveTextContent('Total1,000$10.00');
        expect(panel('mission').getByRole('link')).toHaveAttribute(
            'href',
            `/runs?g=day&days=30&mission=${MISSION}`,
        );
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('opens the runs of a tool over the same days, unless it was only used outside runs', () => {
        const mostUsed = { ...row('search.query', 910, 910, 91), runs: 4 };
        const chatOnly = { ...row('ai.managed', 90, 90, 9), runs: 0 };
        show({ byTool: breakdown('tool', [mostUsed, chatOnly]) });

        const links = panel('tool').getAllByRole('link');
        expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
            ['Web search', '/runs?g=day&days=30&tool=search.query'],
        ]);
    });

    it('reads every row on "See all tools"', async () => {
        const all = [row('search.query', 910, 910, 91), row('metrics.read', 60, 60, 6)];
        fetchMock.mockResolvedValue(answer(breakdown('tool', [...all, row('x.call', 30, 30, 3)])));
        show();

        fireEvent.click(panel('tool').getByRole('button', { name: 'See all tools' }));

        await waitFor(() => expect(names('tool')).toEqual(['Web search', 'Metrics', 'x.call']));
        expect(fetchMock).toHaveBeenCalledWith(
            '/api/usage/costs/by-tool?windowDays=30&full=true',
            expect.anything(),
        );
        expect(panel('tool').queryByRole('button')).toBeNull();
    });

    it('says below the rows, where the button was pressed, that the full list failed', async () => {
        fetchMock.mockResolvedValue(answer(null, false));
        show();

        fireEvent.click(panel('tool').getByRole('button', { name: 'See all tools' }));

        const alert = await panel('tool').findByRole('alert');
        const total = panel('tool').getByTestId('breakdown-total');
        const isBelow = total.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING;
        expect(names('tool')).toHaveLength(2);
        expect(isBelow).toBeTruthy();
    });

    it('names the role of every part of its tables, which are a grid on a phone', () => {
        show();

        const parts = [...document.querySelectorAll('table, thead, tbody, tfoot, tr, th, td')];
        const unnamed = parts.filter((part) => !part.hasAttribute('role'));
        expect(parts.length).toBeGreaterThan(0);
        expect(unnamed).toEqual([]);
    });

    it('retries one panel alone and leaves the others as they are', async () => {
        fetchMock.mockResolvedValue(answer(BY_MISSION));
        show({ byMission: null });
        expect(panel('mission').getByRole('alert')).toHaveTextContent(
            "Spend by Mission couldn't be loaded.",
        );
        expect(names('tool')).toHaveLength(2);

        fireEvent.click(panel('mission').getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(names('mission')).toHaveLength(2));
        expect(panel('mission').queryByRole('alert')).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('shows a dash and the reason for a cost nobody measured, never $0', () => {
        show();

        const own = screen.getByTestId('breakdown-meter-model');
        expect(own).toHaveTextContent('Not measured: no calls in this window.');
        expect(within(own).getAllByText('—')).toHaveLength(2);
        expect(own).not.toHaveTextContent('$0');
        expect(screen.getByTestId('breakdown-meter-credits')).toHaveTextContent('1,000$10.0012');
    });

    it('tells apart what was recorded before spend was split', () => {
        show();

        expect(screen.getByTestId('breakdown-before-meters')).toHaveTextContent(
            '$84.00 was recorded before spend was split this way.',
        );
    });

    it('leaves the note out when the calls before the split cost nothing', () => {
        show({ byMeter: { ...BY_METER, preMeterResidual: { calls: 4, costCents: 0 } } });

        expect(screen.getByTestId('breakdown-meter-credits')).toBeInTheDocument();
        expect(screen.queryByTestId('breakdown-before-meters')).toBeNull();
    });

    it('never shows the numbers of one window under another', async () => {
        fetchMock.mockResolvedValue(answer(null, false));
        show();

        fireEvent.click(screen.getByTestId('breakdown-window-7'));

        await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(3));
        expect(screen.queryAllByTestId('breakdown-row')).toHaveLength(0);
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });
});
