import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Notification } from '@/lib/api/notifications';
import type { NotificationsView } from './notifications-view';

const push = vi.fn();
const unreadNumber = vi.fn();
vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string, values?: { count?: number }) => {
        if (key === 'unreadCount') unreadNumber(values?.count);
        return key;
    },
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push }),
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/components/ui/show-datetime', () => ({ useRelativeTimeText: () => () => 'earlier' }));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (text: string) => toastError(text) } }));

const getNotifications = vi.fn();
const getUnreadNotificationCount = vi.fn();
const markNotificationAsRead = vi.fn();
const markAllNotificationsAsRead = vi.fn();
const dismissNotification = vi.fn();
vi.mock('@/app/actions/notifications', () => ({
    getNotifications: (options: unknown) => getNotifications(options),
    getUnreadNotificationCount: () => getUnreadNotificationCount(),
    markNotificationAsRead: (id: string) => markNotificationAsRead(id),
    markAllNotificationsAsRead: () => markAllNotificationsAsRead(),
    dismissNotification: (id: string) => dismissNotification(id),
}));

import { NotificationsClient } from './NotificationsClient';
import { announceNotificationsChange } from './notifications-changed';
import {
    notificationsQuery,
    parseNotificationsView,
    toNotificationsPage,
} from './notifications-view';

const EVERYTHING: NotificationsView = { unreadOnly: false, category: null };

function notification(position: number): Notification {
    return {
        id: `n${position}`,
        userId: 'u1',
        type: 'info',
        category: 'generation',
        title: `Notice ${position}`,
        message: 'Generation finished',
        isRead: false,
        isDismissed: false,
        isPersistent: false,
        createdAt: '2026-12-01T10:00:00.000Z',
    };
}

/** What the API answers when the list has notifications `from` to `to`. */
function notices(from: number, to: number): Notification[] {
    return Array.from({ length: to - from + 1 }, (_, index) => notification(from + index));
}

function renderList(
    view: NotificationsView = EVERYTHING,
    answer: Notification[] | null = null,
    unreadCount: number | null = 60,
) {
    const initialPage = answer ? toNotificationsPage(answer) : null;
    render(
        <NotificationsClient
            view={view}
            initialPage={initialPage}
            initialUnreadCount={unreadCount}
        />,
    );
}

const olderButton = () => screen.queryByRole('button', { name: 'showOlder' });

describe('NotificationsClient', () => {
    beforeEach(() => {
        cleanup();
        vi.clearAllMocks();
        dismissNotification.mockResolvedValue({ success: true });
        getUnreadNotificationCount.mockResolvedValue({ success: true, count: 59 });
        markNotificationAsRead.mockResolvedValue({ success: true });
        markAllNotificationsAsRead.mockResolvedValue({ success: true });
    });

    it('opens notification 60 with Show older, once each, and then has nothing older', async () => {
        renderList(EVERYTHING, notices(1, 51));
        expect(screen.getByText('Notice 50')).toBeTruthy();
        expect(screen.queryByText('Notice 51')).toBeNull();

        getNotifications.mockResolvedValue({ success: true, notifications: notices(50, 60) });
        fireEvent.click(olderButton() as HTMLElement);

        expect(await screen.findByText('Notice 60')).toBeTruthy();
        expect(getNotifications).toHaveBeenCalledWith({ limit: 51, offset: 50 });
        expect(screen.getAllByText('Notice 50')).toHaveLength(1);
        expect(olderButton()).toBeNull();
    });

    it('skips no notification after one was dismissed', async () => {
        renderList(EVERYTHING, notices(1, 51));
        fireEvent.click(screen.getAllByRole('button', { name: 'dismiss' })[0]);
        await waitFor(() => expect(screen.queryByText('Notice 1')).toBeNull());

        getNotifications.mockResolvedValue({ success: true, notifications: notices(51, 60) });
        fireEvent.click(olderButton() as HTMLElement);

        expect(await screen.findByText('Notice 51')).toBeTruthy();
        expect(getNotifications).toHaveBeenCalledWith({ limit: 51, offset: 49 });
    });

    it('keeps a row on screen under Unread when it is marked read, and skips nothing', async () => {
        renderList({ unreadOnly: true, category: 'generation' }, notices(1, 51));
        fireEvent.click(screen.getAllByRole('button', { name: 'markRead' })[0]);
        await waitFor(() =>
            expect(screen.getAllByRole('button', { name: 'markRead' })).toHaveLength(49),
        );
        expect(screen.getByText('Notice 1')).toBeTruthy();

        getNotifications.mockResolvedValue({ success: true, notifications: [] });
        fireEvent.click(olderButton() as HTMLElement);

        await waitFor(() =>
            expect(getNotifications).toHaveBeenCalledWith({
                limit: 51,
                offset: 49,
                unreadOnly: true,
                category: 'generation',
            }),
        );
    });

    it('follows what is read and dismissed in the bell, and skips nothing', async () => {
        renderList({ unreadOnly: true, category: null }, notices(1, 51));
        await act(async () => announceNotificationsChange('bell', { kind: 'read', id: 'n1' }));
        await act(async () => announceNotificationsChange('bell', { kind: 'dismissed', id: 'n2' }));

        expect(screen.getAllByRole('button', { name: 'markRead' })).toHaveLength(48);
        expect(screen.queryByText('Notice 2')).toBeNull();
        expect(getUnreadNotificationCount).toHaveBeenCalledTimes(2);

        getNotifications.mockResolvedValue({ success: true, notifications: notices(51, 60) });
        fireEvent.click(olderButton() as HTMLElement);
        expect(await screen.findByText('Notice 51')).toBeTruthy();
        expect(getNotifications).toHaveBeenCalledWith({ limit: 51, offset: 48, unreadOnly: true });
    });

    it('offers to mark all as read when only their number could not be read', async () => {
        renderList(EVERYTHING, notices(1, 2), null);
        expect(screen.queryByText('unreadCount')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'markAllRead' }));

        await waitFor(() =>
            expect(screen.queryByRole('button', { name: 'markAllRead' })).toBeNull(),
        );
        expect(markAllNotificationsAsRead).toHaveBeenCalledTimes(1);
    });

    it('opens the link of a row from its button, and marks the row read', async () => {
        const linked = { ...notification(1), actionUrl: '/works/w1', actionLabel: 'Open the Work' };
        renderList(EVERYTHING, [linked]);
        fireEvent.click(screen.getByRole('button', { name: /Open the Work/ }));

        expect(push).toHaveBeenCalledWith('/works/w1');
        await waitFor(() => expect(markNotificationAsRead).toHaveBeenCalledWith('n1'));
    });

    it('says that older ones could not be loaded and keeps the button', async () => {
        renderList(EVERYTHING, notices(1, 51));
        getNotifications.mockRejectedValue(new Error('offline'));
        fireEvent.click(olderButton() as HTMLElement);

        expect(await screen.findByText('olderFailed')).toBeTruthy();
        expect(screen.getByText('Notice 1')).toBeTruthy();
        expect(olderButton()).toBeTruthy();
    });

    it('never shows a list that could not be read as an empty one', async () => {
        renderList();
        expect(screen.getByText('loadFailed')).toBeTruthy();
        expect(screen.queryByText('empty.all')).toBeNull();

        getNotifications.mockResolvedValue({ success: true, notifications: notices(1, 2) });
        fireEvent.click(screen.getByRole('button', { name: 'tryAgain' }));

        expect(await screen.findByText('Notice 2')).toBeTruthy();
        expect(screen.queryByText('loadFailed')).toBeNull();
    });

    it('keeps the chosen category when only the unread ones are asked for', () => {
        renderList({ unreadOnly: false, category: 'task' }, []);
        expect(screen.getByText('empty.filtered')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'filter.unread' }));
        expect(push).toHaveBeenCalledWith('/notifications?show=unread&category=task');
    });

    it('finds the muted notifications under a filter of their own and keeps the unread number', async () => {
        renderList({ unreadOnly: false, category: 'task' }, []);
        fireEvent.click(screen.getByRole('button', { name: 'filter' }));
        expect(push).toHaveBeenCalledWith('/notifications?show=muted&category=task');
        cleanup();

        const view = parseNotificationsView({ show: 'muted' });
        expect(notificationsQuery(view, 0)).toEqual({ limit: 51, offset: 0, silentOnly: true });
        const muted = notices(1, 2).map((row) => ({ ...row, isSilent: true }));
        renderList(view, muted);
        expect(screen.getAllByText('badge')).toHaveLength(2);

        fireEvent.click(screen.getAllByRole('button', { name: 'markRead' })[0]);
        await waitFor(() =>
            expect(screen.getAllByRole('button', { name: 'markRead' })).toHaveLength(1),
        );
        expect(unreadNumber).toHaveBeenLastCalledWith(60);
    });
});
