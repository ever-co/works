import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { TaskBoardRecurring, TaskBoardRecurringTask } from '@/lib/api/tasks';
import { RecurringStrip, RecurringStripField } from './RecurringStrip';

let search = '';

vi.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(search),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
}));

function recurringTask(overrides: Partial<TaskBoardRecurringTask> = {}): TaskBoardRecurringTask {
    return {
        id: 'prices',
        slug: 'T-1',
        title: 'Check the prices',
        state: 'active',
        cadenceRaw: '0 9 * * 1',
        cadenceHuman: 'Mondays at 09:00',
        timezone: 'Europe/Berlin',
        nextOccurrenceAt: '2030-01-07T09:00:00.000Z',
        lastOccurrenceAt: null,
        ...overrides,
    };
}

const THREE: TaskBoardRecurring = {
    total: 3,
    tasks: [
        recurringTask(),
        recurringTask({
            id: 'links',
            title: 'Test the links',
            state: 'paused',
            nextOccurrenceAt: null,
        }),
        recurringTask({
            id: 'report',
            title: 'Write the report',
            state: 'ended',
            nextOccurrenceAt: null,
            lastOccurrenceAt: '2026-08-31T12:00:00.000Z',
        }),
    ],
};

function renderStrip(recurring: TaskBoardRecurring, locale = 'en') {
    const onAsCardsChange = vi.fn();
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <RecurringStrip
                recurring={recurring}
                asCards={false}
                onAsCardsChange={onAsCardsChange}
            />
            <RecurringStripField />
        </NextIntlClientProvider>,
    );
    return onAsCardsChange;
}

const rowOf = (title: string) =>
    screen
        .getAllByTestId('task-recurring-row')
        .find((row) => within(row).queryByText(title) !== null)!;

describe('RecurringStrip', () => {
    beforeEach(() => {
        search = 'view=board';
        window.history.replaceState(null, '', '/tasks?view=board&label=pricing');
    });

    it('is one line until it is unfolded: how many there are and when the next one runs', () => {
        renderStrip(THREE);
        expect(screen.getByText('3 recurring Tasks')).toBeVisible();
        expect(screen.getByTestId('schedule-countdown')).toHaveTextContent(/in \d+d/);
        expect(screen.getByText('Check the prices')).not.toBeVisible();

        fireEvent.click(screen.getByRole('button', { name: 'Show' }));

        expect(window.location.search).toBe('?view=board&label=pricing&recurring=1');
    });

    it('names each with its rhythm and its next run, or why there is none', () => {
        search = 'view=board&recurring=1';
        renderStrip(THREE);
        expect(rowOf('Check the prices')).toHaveTextContent(/Monday.*Europe\/Berlin.*Next: Mon/);
        expect(rowOf('Test the links')).toHaveTextContent('Paused');
        expect(rowOf('Write the report')).toHaveTextContent('Ended, last run Aug 31, 2026');
        expect(screen.getByRole('link', { name: 'Check the prices' })).toHaveAttribute(
            'href',
            '/tasks/prices',
        );
        expect(screen.queryByText(/more .* in Schedules/)).toBeNull();
    });

    it('scrolls with the page on a phone and has its own scroll only from `sm` on', () => {
        search = 'view=board&recurring=1';
        renderStrip(THREE);
        const list = rowOf('Test the links').closest('ul')!;
        expect(list).toHaveClass('sm:max-h-60', 'sm:overflow-y-auto');
        expect(list).not.toHaveClass('max-h-60');
        expect(list).not.toHaveClass('overflow-y-auto');
    });

    it('words the rhythm in the language of the page', () => {
        search = 'view=board&recurring=1';
        renderStrip(THREE, 'de');
        expect(rowOf('Check the prices')).toHaveTextContent(/Montag/);
        expect(rowOf('Test the links')).toHaveTextContent('Pausiert');
    });

    it('stays unfolded when a filter is applied, and folds again', () => {
        search = 'view=board&recurring=1';
        window.history.replaceState(null, '', '/tasks?view=board&recurring=1');
        renderStrip(THREE);
        expect(document.querySelector('input[name="recurring"]')).toHaveAttribute('value', '1');

        fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
        expect(window.location.search).toBe('?view=board');
    });

    it('puts them into the columns on request, and counts those it does not name', () => {
        search = 'view=board&recurring=1';
        const onAsCardsChange = renderStrip({ ...THREE, total: 5 });
        expect(screen.getByText('2 more are in Schedules')).toBeVisible();

        fireEvent.click(screen.getByRole('button', { name: 'Show as cards' }));
        expect(onAsCardsChange).toHaveBeenCalledWith(true);
    });

    it('shows nothing when there is no recurring Task', () => {
        renderStrip({ total: 0, tasks: [] });
        expect(screen.queryByTestId('task-recurring-strip')).toBeNull();
    });
});
