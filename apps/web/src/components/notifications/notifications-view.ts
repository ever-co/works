import type {
    GetNotificationsParams,
    Notification,
    NotificationCategory,
} from '@/lib/api/notifications';
import { ROUTES } from '@/lib/constants';

export const NOTIFICATIONS_PAGE_SIZE = 50;

export const NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
    'generation',
    'agent',
    'task',
    'ai_credits',
    'subscription',
    'security',
    'digest',
    'system',
];

export interface NotificationsView {
    unreadOnly: boolean;
    category: NotificationCategory | null;
    /** The notifications written while In-app was off for their event, and no others. */
    mutedOnly?: boolean;
}

export const SHOWN_NOTIFICATIONS = ['all', 'unread', 'muted'] as const;

export type ShownNotifications = (typeof SHOWN_NOTIFICATIONS)[number];

export function shownIn(view: NotificationsView): ShownNotifications {
    if (view.mutedOnly) return 'muted';
    if (view.unreadOnly) return 'unread';
    return 'all';
}

export function viewShowing(
    shown: ShownNotifications,
    category: NotificationCategory | null,
): NotificationsView {
    const view: NotificationsView = { unreadOnly: shown === 'unread', category };
    if (shown === 'muted') view.mutedOnly = true;
    return view;
}

export interface NotificationsPage {
    rows: Notification[];
    hasOlder: boolean;
}

type SearchParam = string | string[] | undefined;

function firstParam(value: SearchParam): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

/** An unknown filter in the address is ignored, never an empty list. */
export function parseNotificationsView(params: {
    show?: SearchParam;
    category?: SearchParam;
}): NotificationsView {
    const show = firstParam(params.show);
    const category = firstParam(params.category);
    return viewShowing(
        SHOWN_NOTIFICATIONS.find((known) => known === show) ?? 'all',
        NOTIFICATION_CATEGORIES.find((known) => known === category) ?? null,
    );
}

export function notificationsHref(view: NotificationsView): string {
    const params = new URLSearchParams();
    const shown = shownIn(view);
    if (shown !== 'all') params.set('show', shown);
    if (view.category) params.set('category', view.category);
    const query = params.toString();
    if (!query) return ROUTES.DASHBOARD_NOTIFICATIONS;
    return `${ROUTES.DASHBOARD_NOTIFICATIONS}?${query}`;
}

/** The API sends no total: one row more than a page shows whether an older one exists. */
export function notificationsQuery(
    view: NotificationsView,
    offset: number,
): GetNotificationsParams {
    return {
        limit: NOTIFICATIONS_PAGE_SIZE + 1,
        offset,
        ...(view.unreadOnly ? { unreadOnly: true } : {}),
        ...(view.category ? { category: view.category } : {}),
        ...(view.mutedOnly ? { silentOnly: true } : {}),
    };
}

export function toNotificationsPage(answer: Notification[]): NotificationsPage {
    return {
        rows: answer.slice(0, NOTIFICATIONS_PAGE_SIZE),
        hasOlder: answer.length > NOTIFICATIONS_PAGE_SIZE,
    };
}
