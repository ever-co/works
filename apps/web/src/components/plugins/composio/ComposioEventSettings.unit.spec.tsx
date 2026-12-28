import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ComposioTriggerType } from '@/lib/api/plugins-capabilities/composio-triggers';
import { ComposioEventSettings } from './ComposioEventSettings';
import type { TriggerFieldProblem } from './trigger-config';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

const messages = localeMessages('en');
const texts = messages.dashboard.plugins.composio.triggers.dialog;

const event: ComposioTriggerType = {
    slug: 'GMAIL_NEW_GMAIL_MESSAGE',
    name: 'New e-mail',
    needsWebhookSetup: false,
    fields: [{ name: 'filter', label: 'Filter', kind: 'json', required: false }],
};

const NO_PROBLEMS: Record<string, TriggerFieldProblem> = {};

function page(problems: Record<string, TriggerFieldProblem>) {
    return (
        <NextIntlClientProvider locale="en" messages={messages}>
            <ComposioEventSettings
                event={event}
                draft={{ filter: '{from' }}
                problems={problems}
                onChange={vi.fn()}
            />
        </NextIntlClientProvider>
    );
}

afterEach(cleanup);

describe('the optional settings of a Composio event', () => {
    it('open for a problem in them and stay open while it is corrected', () => {
        const { rerender } = render(page(NO_PROBLEMS));
        expect(screen.queryByLabelText('Filter')).toBeNull();

        rerender(page({ filter: 'notJson' }));
        expect(screen.getByText(texts.notJson)).toBeInTheDocument();

        rerender(page({}));
        expect(screen.getByLabelText('Filter')).toBeInTheDocument();
    });

    it('can be closed while there is a problem in them', () => {
        const { rerender } = render(page(NO_PROBLEMS));
        rerender(page({ filter: 'notJson' }));

        fireEvent.click(screen.getByRole('button', { name: texts.optionalSettings }));

        expect(screen.queryByLabelText('Filter')).toBeNull();
    });
});
