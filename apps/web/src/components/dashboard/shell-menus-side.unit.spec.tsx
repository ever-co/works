import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { FleetRunnerStatusView } from '@/lib/api/fleet';
import { NotificationDropdown } from './NotificationDropdown';
import { RunnerStatusPill } from './RunnerStatusPill';

const STATUS: FleetRunnerStatusView = {
    total: 1,
    online: 0,
    busy: 0,
    offline: 1,
    drained: 0,
    refreshIntervalSec: 30,
    loadUnavailable: false,
    nodes: [],
};

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/hooks/use-runner-status-polling', () => ({
    useRunnerStatusPolling: (status: FleetRunnerStatusView) => ({
        status,
        error: null,
        refresh: vi.fn(),
    }),
}));
vi.mock('@/app/actions/notifications', () => ({
    getNotifications: () => Promise.resolve({ success: true, notifications: [] }),
    getUnreadNotificationCount: () => Promise.resolve({ success: true, count: 0 }),
}));

/** `left-0` or `right-0` stays on that side in Arabic and Hebrew, where the shell is mirrored. */
const FIXED_SIDE = /(?:^|[\s:])-?(?:left|right)-/;

async function openInArabic(menu: ReactNode) {
    render(
        <NextIntlClientProvider locale="ar" messages={localeMessages('ar')}>
            {menu}
        </NextIntlClientProvider>,
    );
    await act(async () => {
        fireEvent.click(screen.getByRole('button'));
    });
}

it('opens the notifications from the side the page is read to, across the screen on a phone', async () => {
    await openInArabic(<NotificationDropdown />);
    const panel = screen.getByTestId('notification-panel');
    expect(panel.className).not.toMatch(FIXED_SIDE);
    expect(panel).toHaveClass('fixed', 'inset-x-4', 'sm:absolute', 'sm:end-0');
});

it('opens the runners of the narrow sidebar into the page', async () => {
    await openInArabic(<RunnerStatusPill isCollapsed initialStatus={STATUS} />);
    const popover = screen.getByTestId('runner-status-popover');
    expect(popover.className).not.toMatch(FIXED_SIDE);
    expect(popover).toHaveClass('start-0');
});
