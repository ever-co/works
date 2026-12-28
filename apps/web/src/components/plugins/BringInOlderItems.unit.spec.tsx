import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { UserPlugin } from '@/lib/api/plugins';

const client = vi.hoisted(() => ({ askBackfillSupport: vi.fn(), bringInOlderItems: vi.fn() }));
vi.mock('@/lib/source-backfill-client', () => client);
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { BringInOlderItems } from './BringInOlderItems';

const TRACKER = {
    pluginId: 'tracker-connector',
    name: 'Tracker Connector',
    capabilities: ['connector', 'event-source'],
    state: 'loaded',
    enabled: true,
} as unknown as UserPlugin;

const answer = (data: object) => ({ status: 200, data, body: null });
const refusal = (status: number, body: object | null) => ({ status, data: null, body });
const read = (over: object) =>
    answer({ inserted: 0, duplicates: 0, leftOut: 0, complete: true, ...over });

function show(plugin: Partial<UserPlugin> = {}) {
    return render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <BringInOlderItems plugin={{ ...TRACKER, ...plugin }} />
        </NextIntlClientProvider>,
    );
}

const button = (name: string) => screen.findByRole('button', { name });
const start = async () => userEvent.click(await button('Bring in older items'));

describe('BringInOlderItems', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        client.askBackfillSupport.mockResolvedValue(answer({ supported: true, running: false }));
    });

    it('brings in the days that were chosen and says how many items came', async () => {
        client.bringInOlderItems.mockResolvedValue(
            read({ inserted: 1214, duplicates: 12, leftOut: 1 }),
        );
        show();

        await userEvent.click(await button('How far back: Last 30 days'));
        await userEvent.click(await screen.findByText('Last 90 days'));
        await start();

        expect(client.bringInOlderItems).toHaveBeenCalledWith('tracker-connector', { days: 90 });
        expect(await screen.findByText('1,214 items added, 12 already here.')).toBeTruthy();
        expect(screen.getByText('1 item was left out: too large, or filtered out.')).toBeTruthy();
        expect(screen.getByText('That is everything from the last 90 days.')).toBeTruthy();
    });

    it('goes on where the run stopped and adds the numbers up', async () => {
        client.bringInOlderItems
            .mockResolvedValueOnce(read({ inserted: 200, complete: false, nextCursor: 'page-21' }))
            .mockResolvedValueOnce(read({ inserted: 14, duplicates: 12 }));
        show();

        await start();
        expect(await screen.findByText(/There is more to read/)).toBeTruthy();
        await userEvent.click(await button('Continue'));

        expect(client.bringInOlderItems).toHaveBeenLastCalledWith('tracker-connector', {
            days: 30,
            cursor: 'page-21',
        });
        expect(await screen.findByText('214 items added, 12 already here.')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    });

    it('keeps the place when the service stops answering, and says what to do', async () => {
        client.bringInOlderItems.mockResolvedValue(
            read({
                inserted: 50,
                complete: false,
                nextCursor: 'page-2',
                stoppedBy: 'rate_limited',
            }),
        );
        show();

        await start();

        expect(await screen.findByText('50 items added, 0 already here.')).toBeTruthy();
        expect(screen.getByText(/Wait a few minutes, then try again/)).toBeTruthy();
        expect(await button('Continue')).toBeTruthy();
        expect(await button('Start over')).toBeTruthy();
    });

    it('names what could not be read, and does not call that everything', async () => {
        const orders = { part: 'Orders', reason: 'permission_missing' };
        const returns = { part: 'Returns', reason: 'permission_missing' };
        client.bringInOlderItems
            .mockResolvedValueOnce(
                read({ complete: false, nextCursor: 'page-21', unreadParts: [orders] }),
            )
            .mockResolvedValueOnce(read({ unreadParts: [orders, returns] }));
        const { container } = show();

        await start();
        await userEvent.click(await button('Continue'));

        await waitFor(() =>
            expect(container.textContent).toContain(
                'Not read: Orders and Returns. The key works, but it may not read these items.',
            ),
        );
        expect(screen.queryByText(/Nothing happened|That is everything/)).toBeNull();
    });

    it.each([
        ['a run is going on', refusal(409, { code: 'source_backfill_running' }), /right now/],
        ['the source is off', refusal(404, { code: 'source_not_enabled' }), /is switched off/],
        ['no answer came', refusal(0, null), /The server did not answer/],
    ])('says why nothing was brought in when %s', async (_case, refused, text) => {
        client.bringInOlderItems.mockResolvedValue(refused);
        show();

        await start();

        expect(await screen.findByText(text)).toBeTruthy();
        expect(await button('Bring in older items')).toBeTruthy();
    });

    it('says in one line that a connector cannot look back', async () => {
        client.askBackfillSupport.mockResolvedValue(answer({ supported: false, running: false }));
        show();

        expect(await screen.findByText("Tracker can't bring in older items.")).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('asks again after the first question got no answer', async () => {
        client.askBackfillSupport.mockResolvedValueOnce(refusal(0, null));
        show();

        await userEvent.click(await button('Try again'));

        expect(await button('Bring in older items')).toBeTruthy();
    });

    it.each([
        ['that is off', { enabled: false }],
        ['that could not be loaded', { state: 'error' }],
        ['that is no event source', { capabilities: ['connector'] }],
    ])('shows nothing for a plugin %s', async (_case, over) => {
        const { container } = show(over as Partial<UserPlugin>);

        await waitFor(() => expect(container.innerHTML).toBe(''));
        expect(client.askBackfillSupport).not.toHaveBeenCalled();
    });
});
