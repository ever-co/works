import type { Notification } from '@/lib/api/notifications';

/** The unread number leaves the muted notifications out, so reading one must not lower it. */
export function countsAsUnread(notification: Notification): boolean {
    return !notification.isRead && !notification.isSilent;
}
