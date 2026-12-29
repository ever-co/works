import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { WorkScheduleStatus } from '@/lib/api/enums';
import type { WorkScheduleDto } from '@/lib/api/types-only';
import messages from '../../../../../messages/en.json';
import { WhyStopped } from './WhyStopped';

function draw(over: Partial<WorkScheduleDto>) {
    const schedule = { status: WorkScheduleStatus.PAUSED, failureCount: 3, ...over };
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <WhyStopped schedule={schedule as WorkScheduleDto} />
        </NextIntlClientProvider>,
    );
}

describe('WhyStopped', () => {
    it.each([
        ['failures', 'Stopped after 3 failures in a row. Look at the last runs'],
        ['plan', 'Stopped: your plan does not include this schedule.'],
        ['source', 'Stopped: the settings of this Work could not be read.'],
    ] as const)('says that the %s stopped it, with the next step', (pausedReason, sentence) => {
        draw({ pausedReason });

        expect(screen.getByRole('status')).toHaveTextContent(sentence);
        expect(screen.getByRole('status')).toHaveTextContent('then start it again.');
    });

    it.each([
        ['a person paused it', { pausedReason: 'person' }],
        ['nobody recorded why', { pausedReason: null }],
        ['it runs', { status: WorkScheduleStatus.ACTIVE, pausedReason: 'plan' }],
    ] as const)('says nothing when %s', (_case, over) => {
        draw(over);

        expect(screen.queryByRole('status')).toBeNull();
    });
});
