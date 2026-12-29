import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import messages from '../../../messages/en.json';
import { SchedulesFilters } from './SchedulesFilters';
import { EMPTY_SCHEDULE_FILTERS } from './schedules-filters.shared';

const LONG_NAME = 'Agent for the weekly newsletter of the Balcony Herbs Club';

describe('SchedulesFilters', () => {
    it('keeps the Agent filter within its row when a name is long', () => {
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <SchedulesFilters
                    value={{ ...EMPTY_SCHEDULE_FILTERS, agent: 'a1' }}
                    agents={[{ id: 'a1', name: LONG_NAME }]}
                    onChange={vi.fn()}
                />
            </NextIntlClientProvider>,
        );

        const agentFilter = screen.getByTestId('schedules-filter-agent');
        expect(agentFilter).toHaveDisplayValue(LONG_NAME);
        expect(agentFilter).toHaveClass('max-w-full', 'truncate');
    });
});
