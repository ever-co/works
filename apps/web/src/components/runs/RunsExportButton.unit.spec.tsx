import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import messages from '../../../messages/en.json';
import { RunsExportButton } from './RunsExportButton';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

const AGENT = '0b7e7c1e-6f6a-4c55-9a4c-1f2b3c4d5e6f';

/**
 * Runs ledger (AW-09) — the file holds what the filters show, and a refused
 * download says how many runs are too many and what to narrow.
 */
describe('RunsExportButton', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    let saved: string[];

    beforeEach(() => {
        toast.success.mockReset();
        toast.error.mockReset();
        saved = [];
        fetchMock = vi.fn(
            async () =>
                new Response('startedAt\n', {
                    headers: {
                        'content-disposition':
                            'attachment; filename="runs-2026-11-01-2026-11-30.csv"',
                    },
                }),
        );
        vi.stubGlobal('fetch', fetchMock);
        URL.createObjectURL = vi.fn(() => 'blob:runs');
        URL.revokeObjectURL = vi.fn();
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement,
        ) {
            saved.push(this.download);
        });
        window.history.replaceState(null, '', '/org/garden/activity');
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    function renderButton(over: Partial<ComponentProps<typeof RunsExportButton>> = {}) {
        render(
            <NextIntlClientProvider locale="en" messages={messages}>
                <RunsExportButton
                    query={{
                        granularity: 'month',
                        date: '2026-11-03',
                        timezone: 'UTC',
                        filters: { agentIds: [AGENT], statuses: ['failed'] },
                    }}
                    windowLabel="November 2026"
                    filtered
                    empty={false}
                    {...over}
                />
            </NextIntlClientProvider>,
        );
        return screen.getByTestId('runs-export-csv');
    }

    it('downloads what is filtered now, under the name the server gives', async () => {
        const button = renderButton();
        expect(button).toHaveAttribute(
            'title',
            'Download the runs of November 2026 that match your filters as a CSV file',
        );

        await userEvent.click(button);

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe(
            `/api/runs/export?granularity=month&date=2026-11-03&timezone=UTC&agentId=${AGENT}&status=failed`,
        );
        expect(new Headers(init.headers).get('x-ever-workspace')).toBe('org:garden');
        await waitFor(() => expect(saved).toEqual(['runs-2026-11-01-2026-11-30.csv']));
        expect(toast.success).toHaveBeenCalledWith(
            'The downloaded file has the runs of November 2026 that match your filters',
        );
        expect(button).toBeEnabled();
    });

    it('says what to narrow when too many runs match, and saves nothing', async () => {
        fetchMock.mockResolvedValue(
            Response.json(
                { code: 'runs.exportTooLarge', reason: 'rows', limit: 50_000, actual: 61_204 },
                { status: 400 },
            ),
        );

        await userEvent.click(renderButton());

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'That is more than 50,000 runs. Narrow the window or the filters and try again.',
            ),
        );
        expect(saved).toEqual([]);
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('says so when the file breaks off on the way', async () => {
        const broken = new Response('startedAt\n');
        vi.spyOn(broken, 'blob').mockRejectedValue(new TypeError('network error'));
        fetchMock.mockResolvedValue(broken);

        await userEvent.click(renderButton());

        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
        expect(saved).toEqual([]);
    });

    it('is off, with the reason, when there is nothing to download', () => {
        const button = renderButton({ empty: true });
        expect(button).toBeDisabled();
        expect(button).toHaveAttribute('title', 'There are no runs to download');
    });
});
