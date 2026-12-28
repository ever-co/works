import { useEffect, useRef, useState } from 'react';
import {
    dismissNotification,
    getNotifications,
    getUnreadNotificationCount,
    markAllNotificationsAsRead,
    markNotificationAsRead,
    type ActionResult,
} from '@/app/actions/notifications';
import type { Notification } from '@/lib/api/notifications';
import { countsAsUnread } from './counts-as-unread';
import {
    announceNotificationsChange,
    onNotificationsChange,
    type NotificationsChange,
} from './notifications-changed';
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

async function readUnreadCount(): Promise<number | null> {
    try {
        const result = await getUnreadNotificationCount();
        return result.count ?? null;
    } catch {
        return null;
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
        apply: (row: Notification) => void,
        kind: 'read' | 'dismissed',
    ): Promise<boolean> => {
        if (rowsBeingChanged.current.has(row.id)) return true;
        rowsBeingChanged.current.add(row.id);
        const done = await send(request(row.id));
        rowsBeingChanged.current.delete(row.id);
        if (!done) return false;
        apply(row);
        announceNotificationsChange('page', { kind, id: row.id });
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

    const applyRead = (row: Notification) => {
        if (row.isRead) return;
        if (view.unreadOnly) nextOffset.current -= 1;
        setRows((current) =>
            current.map((known) => (known.id === row.id ? { ...known, isRead: true } : known)),
        );
        if (countsAsUnread(row)) setUnreadCount(oneLess);
    };

    const applyDismiss = (row: Notification) => {
        const wasInServerList = !view.unreadOnly || !row.isRead;
        if (wasInServerList) nextOffset.current -= 1;
        setRows((current) => current.filter((known) => known.id !== row.id));
        if (countsAsUnread(row)) setUnreadCount(oneLess);
    };

    const applyAllRead = () => {
        if (view.unreadOnly) {
            nextOffset.current = 0;
            setHasOlder(false);
        }
        setRows((current) => current.map((known) => ({ ...known, isRead: true })));
        setUnreadCount(0);
    };

    const markRead = (row: Notification): Promise<boolean> =>
        changeRow(row, markNotificationAsRead, applyRead, 'read');

    const dismiss = (row: Notification): Promise<boolean> =>
        changeRow(row, dismissNotification, applyDismiss, 'dismissed');

    const markAllRead = async (): Promise<boolean> => {
        const done = await send(markAllNotificationsAsRead());
        if (!done) return false;
        applyAllRead();
        announceNotificationsChange('page', { kind: 'allRead' });
        return true;
    };

    /** The bell can also hold a row that is not loaded here, so the count is read again. */
    const applyBellChange = async (change: NotificationsChange) => {
        if (change.kind === 'allRead') {
            applyAllRead();
            return;
        }
        const row = rows.find((known) => known.id === change.id);
        if (row && change.kind === 'read') applyRead(row);
        if (row && change.kind === 'dismissed') applyDismiss(row);
        const count = await readUnreadCount();
        if (count !== null) setUnreadCount(count);
    };

    useEffect(() => onNotificationsChange('bell', (change) => void applyBellChange(change)));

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
