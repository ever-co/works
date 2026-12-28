import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

import messages from '../../../messages/en.json';
import type { ScheduleStop } from '@/lib/api/schedules';
import type { AttentionItem } from './dashboard-signals.types';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

import { AttentionSection } from './AttentionSection';

function stopped(name: string, reason: ScheduleStop['reason'], failures = 0): AttentionItem {
    return {
        id: `schedule:${name}`,
        kind: 'schedule-paused',
        severity: 'warning',
        label: name,
        href: `/works/${name}/generator/schedule`,
        stop: { reason, at: null, failures: failures || null },
    };
}

function draw(items: AttentionItem[], stoppedSchedules?: number) {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <AttentionSection items={items} stoppedSchedules={stoppedSchedules} />
        </NextIntlClientProvider>,
    );
}

describe('AttentionSection: schedules that stopped', () => {
    it('says why each one stopped and opens the page where it is resumed', () => {
        draw([
            stopped('prices', 'plan'),
            stopped('news', 'failures', 3),
            stopped('events', 'source'),
            stopped('jobs', 'unknown'),
        ]);

        expect(
            screen.getByText('“prices” stopped: your plan does not include this schedule'),
        ).toBeInTheDocument();
        expect(screen.getByText('“news” stopped after 3 failures in a row')).toBeInTheDocument();
        expect(
            screen.getByText('“events” stopped: its settings could not be read'),
        ).toBeInTheDocument();
        expect(screen.getByText('“jobs” is paused, and its last run failed')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /“prices” stopped/ })).toHaveAttribute(
            'href',
            '/works/prices/generator/schedule',
        );
    });

    it('claims no failures when their count is gone', () => {
        draw([stopped('news', 'failures', 0)]);
        expect(screen.getByText('“news” is paused, and its last run failed')).toBeInTheDocument();
        expect(screen.queryByText(/0 failures/)).toBeNull();
    });

    it('links to the paused schedules only when some of them have no card', () => {
        draw([stopped('prices', 'plan')], 1);
        expect(screen.queryByTestId('attention-all-paused')).toBeNull();

        draw([stopped('news', 'plan')], 7);
        expect(screen.getByTestId('attention-all-paused')).toHaveAttribute(
            'href',
            '/activity?view=schedules&status=paused',
        );
    });
});
