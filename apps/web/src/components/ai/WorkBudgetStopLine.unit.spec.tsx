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

import { readWorkBudgetStop } from '@/lib/budgets/work-budget-stop';
import { chatStreamErrorText } from '@/lib/demo/chat-stream-error';
import { WorkBudgetStopLine } from './WorkBudgetStopLine';

const CAP = {
    code: 'work_budget_exceeded',
    workId: 'work-1',
    workName: 'Garden shop',
    capCents: 2_000,
    currency: 'usd',
    resetsAt: '2026-11-01T00:00:00.000Z',
    canRaiseCap: true,
};

/** Shows what the chat makes of the API's answer, on its way through the stream. */
function show(error: Record<string, unknown>, pluginName?: string) {
    const refusal = new APICallError({
        message: 'Payment Required',
        url: 'http://localhost/api/v1/chat/completions',
        requestBodyValues: {},
        statusCode: 402,
        responseBody: JSON.stringify({ error: { message: 'raw', ...error } }),
        isRetryable: false,
    });
    const stop = readWorkBudgetStop(chatStreamErrorText(refusal));
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <WorkBudgetStopLine stop={stop!} pluginName={pluginName} />
        </NextIntlClientProvider>,
    );
    return screen.getByTestId('work-budget-stop');
}

describe('a chat stopped by a cap of the Work', () => {
    afterEach(cleanup);

    it('names the Work, the cap and the day, and links to the page that raises it', () => {
        const line = show(CAP);
        expect(line).toHaveTextContent('Garden shop');
        expect(line).toHaveTextContent('$20.00');
        expect(line).toHaveTextContent('November 1');
        expect(screen.getByRole('link', { name: 'Raise the cap' })).toHaveAttribute(
            'href',
            '/works/work-1/settings/budgets-usage',
        );
    });

    it('names the plugin a cap is for, without a link for somebody who may not raise it', () => {
        const line = show({ ...CAP, pluginId: 'provider-a', canRaiseCap: false }, 'Provider A');
        expect(line).toHaveTextContent('for Provider A');
        expect(screen.queryByRole('link')).toBeNull();
    });

    it.each([[{ code: 'work_budget_exceeded' }], [{ code: 'budget_exceeded', capCents: 2_000 }]])(
        'says only that a cap was reached when it was told no more: %j',
        (error) => {
            const line = show(error);
            expect(line).toHaveTextContent('A spending cap was reached, so AI calls are stopped.');
        },
    );
});
