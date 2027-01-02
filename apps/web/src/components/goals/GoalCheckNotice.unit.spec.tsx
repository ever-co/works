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

import { GoalCheckNotice } from './GoalCheckNotice';

const FAILED = {
    id: 'g1',
    status: 'active',
    archivedAt: null,
    metricSource: { pluginId: 'shop-metrics', metricId: 'orders' },
    currentValueAt: '2026-12-07T09:00:00.000Z',
    lastCheckedAt: '2026-12-08T09:00:00.000Z',
    lastCheckError: 'keyRefused',
    failedChecks: 3,
} as unknown as Goal;

const COUNTED_BY_WORK: Partial<Goal> = {
    metricSource: { pluginId: 'work-metrics', metricId: 'agents', params: { workId: 'w1' } },
};

function sourceIn(state: WorkMetricsSourceStatus['state']): WorkMetricsSourceStatus {
    return { state, workId: 'w1', providerName: null, supportedWindows: [] };
}

function renderNotice(
    goal: Partial<Goal> = {},
    source: WorkMetricsSourceStatus | null = null,
    canEdit = true,
) {
    render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
            <GoalCheckNotice goal={{ ...FAILED, ...goal }} source={source} canEdit={canEdit} />
        </NextIntlClientProvider>,
    );
    return screen.queryByRole('status');
}

describe('GoalCheckNotice', () => {
    afterEach(cleanup);

    it('says why the check failed, when one last worked, and leads to the key', () => {
        const notice = renderNotice();

        expect(notice?.textContent).toContain(
            'The last check failed. The source refused the key. Enter a new one.',
        );
        expect(notice?.textContent).toMatch(/Last good check: .*Dec.* 8/);
        expect(notice?.textContent).toContain('The number may be old.');
        expect(screen.getByRole('link').getAttribute('href')).toBe('/plugins/shop-metrics');
    });

    it('takes the time of the shown number for a Goal from before the checks were kept', () => {
        const notice = renderNotice({ lastCheckedAt: null });

        expect(notice?.textContent).toMatch(/Last good check: .*Dec.* 7/);
    });

    it('says so when no check has worked yet', () => {
        const notice = renderNotice({ lastCheckedAt: null, currentValueAt: null });

        expect(notice?.textContent).toContain('No check has worked yet.');
    });

    it.each<[NonNullable<Goal['lastCheckError']>, Partial<Goal>, string]>([
        ['capReached', {}, '/settings/usage'],
        ['notConnected', {}, '/plugins'],
        ['notReachable', COUNTED_BY_WORK, '/works/w1/plugins'],
    ])('leads to the place that puts %s right', (lastCheckError, goal, href) => {
        renderNotice({ ...goal, lastCheckError }, sourceIn('ready'));

        expect(screen.getByRole('link').getAttribute('href')).toBe(href);
    });

    it('offers no link to someone who can only read the Goal', () => {
        renderNotice({}, null, false);

        expect(screen.queryByRole('link')).toBeNull();
    });

    it.each<[string, Partial<Goal>, WorkMetricsSourceStatus | null]>([
        ['after a good check', { lastCheckError: null }, null],
        ['for a Goal without a source', { metricSource: null }, null],
        ['for a finished Goal', { status: 'completed' }, null],
        ['next to a notice that names the cause', {}, sourceIn('analyticsNotConnected')],
    ])('shows nothing %s', (_when, goal, source) => {
        expect(renderNotice(goal, source)).toBeNull();
    });
});
