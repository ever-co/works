import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import DashboardError from './error';

describe('the error page of the dashboard', () => {
    const retry = vi.fn();

    function renderPage(error: Error & { digest?: string }) {
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
                <DashboardError error={error} retry={retry} />
            </NextIntlClientProvider>,
        );
    }

    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(cleanup);

    it('asks the server for the page again', () => {
        renderPage(Object.assign(new Error('hidden'), { digest: '3004717806' }));

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(retry).toHaveBeenCalledTimes(1);
        expect(screen.getByText(/3004717806/)).toBeInTheDocument();
    });
});
