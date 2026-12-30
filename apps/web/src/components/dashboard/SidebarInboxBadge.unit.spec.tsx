import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INBOX_POLL_INTERVAL_MS } from '@/lib/api/inbox.shared';

const { getInboxUnreadCountAction } = vi.hoisted(() => ({ getInboxUnreadCountAction: vi.fn() }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/actions/dashboard/inbox', () => ({ getInboxUnreadCountAction }));

import { SidebarInboxBadge } from './SidebarInboxBadge';

describe('SidebarInboxBadge', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('keeps the last count while the API does not answer', async () => {
        getInboxUnreadCountAction.mockResolvedValueOnce(3);
        render(<SidebarInboxBadge />);
        await act(() => vi.advanceTimersByTimeAsync(0));

        getInboxUnreadCountAction.mockRejectedValueOnce(new Error('no answer'));
        await act(() => vi.advanceTimersByTimeAsync(INBOX_POLL_INTERVAL_MS));

        expect(getInboxUnreadCountAction).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId('sidebar-inbox-badge').textContent).toBe('3');
    });
});
