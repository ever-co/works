import { cleanup, render, screen } from '@testing-library/react';
import { APICallError } from 'ai';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

vi.mock('server-only', () => ({}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { readAccountBudgetStop } from '@/lib/budgets/account-budget-stop';
import { chatStreamErrorText } from '@/lib/demo/chat-stream-error';
import { AccountBudgetStopLine } from './AccountBudgetStopLine';

/** What the API answers the chat with once the account-wide monthly cap is spent. */
function capRefusal(code: string) {
    return new APICallError({
        message: 'Payment Required',
        url: 'http://localhost/api/v1/chat/completions',
        requestBodyValues: {},
        statusCode: 402,
        responseBody: JSON.stringify({
            error: {
                message: 'Your account reached its monthly spending cap',
                type: 'budget_exceeded',
                code,
                spentCents: 5_012,
                capCents: 5_000,
                currency: 'usd',
            },
        }),
        isRetryable: false,
    });
}

describe('a chat stopped by the account-wide monthly cap', () => {
    afterEach(cleanup);

    it('names the cap and links to the setting that raises it', () => {
        const stop = readAccountBudgetStop(
            chatStreamErrorText(capRefusal('account_budget_exceeded')),
        );
        expect(stop).toEqual({ capCents: 5_000, currency: 'usd' });

        render(
            <NextIntlClientProvider locale="en" messages={messages}>
                <AccountBudgetStopLine stop={stop!} />
            </NextIntlClientProvider>,
        );

        expect(screen.getByTestId('account-budget-stop')).toHaveTextContent(
            'monthly spending cap of $50.00',
        );
        expect(screen.getByRole('link', { name: 'Open account-wide budgets' })).toHaveAttribute(
            'href',
            '/settings/work-agent#account-budgets',
        );
    });

    it('leaves every other refusal on the default text', () => {
        const text = chatStreamErrorText(capRefusal('something_else'));
        expect(text).toBe('An error occurred.');
        expect(readAccountBudgetStop(text)).toBeNull();
    });
});
