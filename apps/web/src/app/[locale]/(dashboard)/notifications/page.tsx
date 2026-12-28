import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NotificationsClient } from '@/components/notifications/NotificationsClient';
import {
    notificationsHref,
    notificationsQuery,
    parseNotificationsView,
    toNotificationsPage,
} from '@/components/notifications/notifications-view';
import { notificationsAPI } from '@/lib/api/notifications';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.notificationsPage');
    return { title: t('title') };
}

/**
 * `/notifications` — every notification, not only the latest ones the bell
 * loads. `?show=unread` and `?category=` keep a filtered list linkable. A list
 * that could not be read reaches the client as `null`, never as an empty one.
 */
export default async function NotificationsPage({
    searchParams,
}: {
    searchParams: Promise<{ show?: string | string[]; category?: string | string[] }>;
}) {
    const view = parseNotificationsView(await searchParams);
    const [firstPage, unreadCount] = await Promise.all([
        notificationsAPI
            .getAll(notificationsQuery(view, 0))
            .then((answer) => toNotificationsPage(answer.notifications))
            .catch(() => null),
        notificationsAPI
            .getUnreadCount()
            .then((answer) => answer.count)
            .catch(() => null),
    ]);

    return (
        <NotificationsClient
            key={notificationsHref(view)}
            view={view}
            initialPage={firstPage}
            initialUnreadCount={unreadCount}
        />
    );
}
