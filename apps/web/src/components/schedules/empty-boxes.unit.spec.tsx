import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { SchedulesEmptyState } from './SchedulesEmptyState';
import { TriggersManager } from './TriggersManager';

vi.mock('@/app/actions/dashboard/inbound-triggers', () => ({
    listInboundTriggersAction: () => Promise.resolve({ success: true, data: [] }),
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));

function renderInEnglish(element: ReactElement) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            {element}
        </NextIntlClientProvider>,
    );
}

it('keeps the text of an empty Trigger list off the border of its box', async () => {
    renderInEnglish(<TriggersManager />);

    expect(await screen.findByText(/^No triggers yet/)).toHaveClass('border-dashed', 'px-4');
});

it('keeps the text off the border when no Schedule matches the filters', () => {
    renderInEnglish(
        <SchedulesEmptyState variant="filtered" unfilteredTotal={3} onClear={vi.fn()} />,
    );

    expect(screen.getByTestId('schedules-empty-filtered')).toHaveClass('border-dashed', 'px-4');
});
