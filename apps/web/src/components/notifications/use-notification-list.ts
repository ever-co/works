import { useRef, useState } from 'react';
import {
    dismissNotification,
    getNotifications,
    markAllNotificationsAsRead,
    markNotificationAsRead,
    type ActionResult,
} from '@/app/actions/notifications';
import type { Notification } from '@/lib/api/notifications';
import { announceNotificationsChanged } from './notifications-changed';
import {
    notificationsQuery,
    toNotificationsPage,
    type NotificationsPage,
    type NotificationsView,
} from './notifications-view';

type ReadState = 'idle' | 'loading' | 'failed';

async function readPage(
    view: NotificationsView,
    offset: number,
): Promise<NotificationsPage | null> {
    try {
        const result = await getNotifications(notificationsQuery(view, offset));
        if (!result.success || !result.notifications) return null;
        return toNotificationsPage(result.notifications);
    } catch {
        return null;
    }
}

async function succeeded(change: Promise<ActionResult>): Promise<boolean> {
    try {
        const result = await change;
        return result.success;
    } catch {
        return false;
    }
}

/** An unknown count stays unknown. */
function oneLess(count: number | null): number | null {
    if (count === null) return null;
    return Math.max(0, count - 1);
}

function withoutKnownRows(known: Notification[], older: Notification[]): Notification[] {
    const knownIds = new Set(known.map((row) => row.id));
    return older.filter((row) => !knownIds.has(row.id));
}

/**
 * The loaded part of the list. `nextOffset` counts the loaded rows that the
 * server still returns for this view: a dismissed row, or one marked read under
 * "Unread", leaves the server's list and would otherwise make the next page
 * skip a notification.
 */
export function useNotificationList(
    view: NotificationsView,
    initialPage: NotificationsPage | null,
    /** Null when it could not be read. */
    initialUnreadCount: number | null,
) {
    const [rows, setRows] = useState<Notification[]>(initialPage?.rows ?? []);
    const [hasOlder, setHasOlder] = useState(initialPage?.hasOlder ?? false);
    const [firstRead, setFirstRead] = useState<ReadState>(initialPage ? 'idle' : 'failed');
    const [olderRead, setOlderRead] = useState<ReadState>('idle');
    const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
    const nextOffset = useRef(initialPage?.rows.length ?? 0);
    const lastChange = useRef<Promise<boolean>>(Promise.resolve(true));
    const rowsBeingChanged = useRef(new Set<string>());

    const send = (request: Promise<ActionResult>): Promise<boolean> => {
        const change = succeeded(request);
        lastChange.current = change;
        return change;
    };

    /** A second click on a row whose change is still on its way does nothing. */
    const changeRow = async (
        row: Notification,
        request: (id: string) => Promise<ActionResult>,
        apply: () => void,
    ): Promise<boolean> => {
        if (rowsBeingChanged.current.has(row.id)) return true;
        rowsBeingChanged.current.add(row.id);
        const done = await send(request(row.id));
        rowsBeingChanged.current.delete(row.id);
        if (!done) return false;
        apply();
        announceNotificationsChanged();
        return true;
    };

    const retryFirstPage = async () => {
        setFirstRead('loading');
        const page = await readPage(view, 0);
        if (!page) {
            setFirstRead('failed');
            return;
        }
        nextOffset.current = page.rows.length;
        setRows(page.rows);
        setHasOlder(page.hasOlder);
        setFirstRead('idle');
    };

    const showOlder = async () => {
        setOlderRead('loading');
        await lastChange.current;
        const page = await readPage(view, nextOffset.current);
        if (!page) {
            setOlderRead('failed');
            return;
        }
        nextOffset.current += page.rows.length;
        setRows((current) => [...current, ...withoutKnownRows(current, page.rows)]);
        setHasOlder(page.hasOlder);
        setOlderRead('idle');
    };

    const markRead = (row: Notification): Promise<boolean> =>
        changeRow(row, markNotificationAsRead, () => {
            if (view.unreadOnly) nextOffset.current -= 1;
            setRows((current) =>
                current.map((known) => (known.id === row.id ? { ...known, isRead: true } : known)),
            );
            setUnreadCount(oneLess);
        });

    const dismiss = (row: Notification): Promise<boolean> =>
        changeRow(row, dismissNotification, () => {
            const wasInServerList = !view.unreadOnly || !row.isRead;
            if (wasInServerList) nextOffset.current -= 1;
            setRows((current) => current.filter((known) => known.id !== row.id));
            if (!row.isRead) setUnreadCount(oneLess);
        });

    const markAllRead = async (): Promise<boolean> => {
        const done = await send(markAllNotificationsAsRead());
        if (!done) return false;
        if (view.unreadOnly) {
            nextOffset.current = 0;
            setHasOlder(false);
        }
        setRows((current) => current.map((known) => ({ ...known, isRead: true })));
        setUnreadCount(0);
        announceNotificationsChanged();
        return true;
    };

    return {
        rows,
        hasOlder,
        firstRead,
        olderRead,
        unreadCount,
        retryFirstPage,
        showOlder,
        markRead,
        markAllRead,
        dismiss,
    };
}
