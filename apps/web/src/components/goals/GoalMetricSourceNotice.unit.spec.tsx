import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { WorkMetricsSourceStatus } from '@ever-works/contracts';
import type { Goal } from '@/lib/api/goals';
import messages from '../../../messages/en.json';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children?: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { GoalMetricSourceNotice } from './GoalMetricSourceNotice';

const GOAL = {
    id: 'g1',
    status: 'active',
    archivedAt: null,
    window: 'total',
    metricSource: { pluginId: 'work-metrics', metricId: 'conversions', params: { workId: 'w1' } },
} as unknown as Goal;

function renderNotice(source: Partial<WorkMetricsSourceStatus> | null, goal: Partial<Goal> = {}) {
    const status = source && {
        state: 'ready' as const,
        workId: 'w1',
        providerName: null,
        supportedWindows: [],
        ...source,
    };
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <GoalMetricSourceNotice goal={{ ...GOAL, ...goal }} source={status} />
        </NextIntlClientProvider>,
    );
    return screen.queryByRole('status');
}

describe('GoalMetricSourceNotice', () => {
    afterEach(cleanup);

    it('says to connect analytics and leads to the plugins of the Work', () => {
        const notice = renderNotice({ state: 'analyticsNotConnected' });

        expect(notice?.textContent).toContain('Connect analytics to measure conversions');
        const link = screen.getByRole('link', { name: "Open the Work's plugins" });
        expect(link.getAttribute('href')).toBe('/works/w1/plugins');
    });

    it('names the plugin and the windows it can count when the Goal uses another one', () => {
        const notice = renderNotice({
            state: 'windowNotSupported',
            providerName: 'Site analytics',
            supportedWindows: ['day', 'week', 'month'],
        });

        expect(notice?.textContent).toContain(
            'Site analytics counts conversions for: Daily, Weekly, and Monthly.',
        );
        expect(notice?.textContent).toContain('“Total”');
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('stays away while the number can be read or nobody could tell', () => {
        expect(renderNotice({ state: 'ready' })).toBeNull();
        expect(renderNotice({ state: 'notChecked' })).toBeNull();
        expect(renderNotice(null)).toBeNull();
    });

    it('stays away from a Goal that is not measured any more', () => {
        expect(
            renderNotice({ state: 'analyticsNotConnected' }, { status: 'completed' }),
        ).toBeNull();
        expect(
            renderNotice(
                { state: 'analyticsNotConnected' },
                { archivedAt: '2026-12-28T10:00:00.000Z' },
            ),
        ).toBeNull();
    });
});
