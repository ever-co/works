import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import de from '../../../messages/de.json';
import en from '../../../messages/en.json';
import type { MissionSpendHistory as SpendHistory } from '@/lib/api/missions';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

const getMissionSpendHistoryAction = vi.fn();
vi.mock('@/app/actions/dashboard/missions', () => ({
    getMissionSpendHistoryAction: (...args: unknown[]) => getMissionSpendHistoryAction(...args),
}));
// The bars have their own spec (`MissionSpendChart.unit.spec.tsx`).
vi.mock('./MissionSpendChart', () => ({
    MissionSpendChart: () => <div data-testid="mission-spend-chart" />,
}));

import { MissionSpendHistory } from './MissionSpendHistory';

const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

function historyOf(spends: number[], capCents: number | null = null): SpendHistory {
    return {
        months: MONTHS.map((month, index) => ({ month, spendCents: spends[index] })),
        capCents,
        currency: 'usd',
    };
}

function draw(locale: 'en' | 'de' = 'en', currentSpendCents = 0) {
    const messages = { en, de }[locale];
    return (
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            <MissionSpendHistory missionId="m1" currentSpendCents={currentSpendCents} />
        </NextIntlClientProvider>
    );
}

beforeEach(() => vi.clearAllMocks());

describe('MissionSpendHistory', () => {
    it('draws the months and says the same amounts in a table, with the cap of today', async () => {
        getMissionSpendHistoryAction.mockResolvedValue(
            historyOf([0, 1_250, 90, 0, 2_000, 415], 5_000),
        );

        render(draw());

        expect(await screen.findByTestId('mission-spend-chart')).toBeTruthy();
        const rows = within(screen.getByRole('table')).getAllByRole('row');
        expect(rows.map((row) => row.textContent)).toEqual([
            'MonthSpend',
            'July 2026$0.00',
            'August 2026$12.50',
            'September 2026$0.90',
            'October 2026$0.00',
            'November 2026$20.00',
            'December 2026$4.15',
        ]);
        expect(screen.getByText('Monthly cap today: $50.00')).toBeTruthy();
        expect(screen.getByText('The current month is not over yet.')).toBeTruthy();
    });

    it('writes months and amounts in the language of the page', async () => {
        getMissionSpendHistoryAction.mockResolvedValue(historyOf([0, 0, 0, 0, 0, 415]));

        render(draw('de'));

        const row = await screen.findByRole('row', { name: /Dezember 2026/ });
        expect(row.textContent).toBe('Dezember 20264,15\u00a0$');
        expect(screen.queryByText(/Monatliches Limit heute/)).toBeNull();
    });

    it('says one sentence and draws nothing when no month has any spend', async () => {
        getMissionSpendHistoryAction.mockResolvedValue(historyOf([0, 0, 0, 0, 0, 0], 5_000));

        render(draw());

        expect(
            await screen.findByText('This Mission spent nothing in the last six months.'),
        ).toBeTruthy();
        expect(screen.queryByTestId('mission-spend-chart')).toBeNull();
        expect(screen.queryByRole('table')).toBeNull();
    });

    it('offers to try again when the months could not be read', async () => {
        getMissionSpendHistoryAction
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce(historyOf([0, 0, 0, 0, 0, 415]));

        render(draw());
        fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

        expect(await screen.findByRole('table')).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('reads again when the spend of this month in the budget above changes', async () => {
        getMissionSpendHistoryAction.mockResolvedValue(historyOf([0, 0, 0, 0, 0, 415]));

        const { rerender } = render(draw('en', 415));
        await screen.findByRole('table');
        rerender(draw('en', 415));
        expect(getMissionSpendHistoryAction).toHaveBeenCalledTimes(1);

        rerender(draw('en', 500));
        expect(getMissionSpendHistoryAction).toHaveBeenCalledTimes(2);
        await screen.findByRole('table');
    });
});
