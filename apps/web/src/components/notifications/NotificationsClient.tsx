'use client';

import { useTransition } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Link, useRouter } from '@/i18n/navigation';
import type { Notification } from '@/lib/api/notifications';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import { NotificationItem } from './NotificationItem';
import {
    NOTIFICATION_CATEGORIES,
    SHOWN_NOTIFICATIONS,
    notificationsHref,
    shownIn,
    viewShowing,
    type NotificationsPage,
    type NotificationsView,
    type ShownNotifications,
} from './notifications-view';
import { isSafeNavTarget } from './safe-nav-target';
import { useNotificationList } from './use-notification-list';

const ALL_CATEGORIES = 'all';

interface NotificationsClientProps {
    view: NotificationsView;
    /** Null when the first page could not be read. */
    initialPage: NotificationsPage | null;
    /** Null when it could not be read. */
    initialUnreadCount: number | null;
}

/** Every notification of the signed-in person, newest first, one page at a time. */
export function NotificationsClient({
    view,
    initialPage,
    initialUnreadCount,
}: NotificationsClientProps) {
    const t = useTranslations('dashboard.notificationsPage');
    const tBell = useTranslations('dashboard.header.notifications');
    const tMuted = useTranslations('dashboard.mutedNotifications');
    const tCommon = useTranslations('common.ui');
    const router = useRouter();
    const [isChangingView, startViewChange] = useTransition();
    const list = useNotificationList(view, initialPage, initialUnreadCount);

    const shown = shownIn(view);
    const isMutedView = shown === 'muted';
    const isFiltered = shown !== 'all' || view.category !== null;
    const isFirstReadPending = list.firstRead === 'loading';
    const hasFailed = list.firstRead !== 'idle';
    const isEmpty = !hasFailed && list.rows.length === 0 && !list.hasOlder;
    const isLoadingOlder = list.olderRead === 'loading';
    const unreadCount = list.unreadCount ?? 0;
    const hasUnread = unreadCount > 0 || list.rows.some((row) => !row.isRead);

    const filterLabel = (filter: ShownNotifications): string => {
        if (filter === 'muted') return tMuted('filter');
        return t(`filter.${filter}`);
    };

    const emptyText = (): string => {
        if (isMutedView) return tMuted('empty');
        if (isFiltered) return t('empty.filtered');
        return t('empty.all');
    };

    const openView = (next: NotificationsView) => {
        startViewChange(() => router.push(notificationsHref(next)));
    };

    const chooseCategory = (value: string) => {
        const category = NOTIFICATION_CATEGORIES.find((known) => known === value) ?? null;
        openView({ ...view, category });
    };

    const markRead = async (row: Notification) => {
        const done = await list.markRead(row);
        if (!done) toast.error(t('markReadFailed'));
    };

    const markAllRead = async () => {
        const done = await list.markAllRead();
        if (!done) toast.error(t('markAllReadFailed'));
    };

    const dismiss = async (row: Notification) => {
        const done = await list.dismiss(row);
        if (!done) toast.error(tBell('dismissFailed'));
    };

    const openLink = (url: string) => {
        if (isSafeNavTarget(url)) router.push(url);
    };

    return (
        <div className="p-4 sm:p-6 lg:p-8" data-testid="notifications-page">
            <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-xl font-semibold text-text dark:text-text-dark">
                        {t('title')}
                        {unreadCount > 0 && (
                            <span className="ms-2 text-sm font-normal text-text-muted dark:text-text-muted-dark">
                                {tBell('unreadCount', { count: unreadCount })}
                            </span>
                        )}
                    </h1>
                    <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('subtitle')}
                    </p>
                </div>
                {hasUnread && (
                    <Button variant="secondary" size="sm" onClick={() => void markAllRead()}>
                        <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        {tBell('markAllRead')}
                    </Button>
                )}
            </header>

            <div className="mb-4 flex flex-wrap items-center gap-2">
                <div
                    role="group"
                    aria-label={t('filter.label')}
                    className="flex items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5 dark:border-border-dark dark:bg-surface-dark"
                >
                    {SHOWN_NOTIFICATIONS.map((filter) => {
                        const isChosen = shown === filter;
                        return (
                            <button
                                key={filter}
                                type="button"
                                aria-pressed={isChosen}
                                onClick={() => openView(viewShowing(filter, view.category))}
                                className={cn(
                                    'cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                                    isChosen
                                        ? 'bg-card text-text shadow-sm dark:bg-card-primary-dark dark:text-text-dark'
                                        : 'text-text-muted hover:text-text-secondary dark:text-text-muted-dark dark:hover:text-text-secondary-dark',
                                )}
                            >
                                {filterLabel(filter)}
                            </button>
                        );
                    })}
                </div>
                <Select
                    size="sm"
                    className="w-44"
                    aria-label={t('category.label')}
                    value={view.category ?? ALL_CATEGORIES}
                    onValueChange={chooseCategory}
                >
                    <option value={ALL_CATEGORIES}>{t('category.all')}</option>
                    {NOTIFICATION_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                            {t(`category.${category}`)}
                        </option>
                    ))}
                </Select>
                <Link
                    href={ROUTES.DASHBOARD_SETTINGS_NOTIFICATIONS}
                    className="ms-auto text-xs text-primary hover:underline dark:text-primary-dark"
                >
                    {tBell('settingsLink')}
                </Link>
            </div>

            {isMutedView && list.rows.length > 0 && (
                <p className="mb-3 text-sm text-text-secondary dark:text-text-secondary-dark">
                    {tMuted('explain')}
                </p>
            )}

            <section
                aria-label={t('title')}
                aria-busy={isChangingView || isFirstReadPending}
                className={cn(
                    'overflow-hidden rounded-xl border border-border transition-opacity dark:border-border-dark',
                    isChangingView && 'opacity-60',
                )}
            >
                {hasFailed && (
                    <div className="flex flex-col items-center gap-3 p-8 text-center" role="alert">
                        <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                            {t('loadFailed')}
                        </p>
                        <Button
                            variant="secondary"
                            size="sm"
                            loading={isFirstReadPending}
                            disabled={isFirstReadPending}
                            onClick={() => void list.retryFirstPage()}
                        >
                            {t('tryAgain')}
                        </Button>
                    </div>
                )}

                {isEmpty && (
                    <div className="flex flex-col items-center gap-3 p-8 text-center">
                        <Bell
                            className="h-10 w-10 text-text-muted dark:text-text-muted-dark"
                            strokeWidth={1.5}
                            aria-hidden="true"
                        />
                        <p className="text-sm text-text-muted dark:text-text-muted-dark">
                            {emptyText()}
                        </p>
                        {isFiltered && (
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => openView({ unreadOnly: false, category: null })}
                            >
                                {t('empty.showAll')}
                            </Button>
                        )}
                    </div>
                )}

                {list.rows.length > 0 && (
                    <div className="divide-y divide-border dark:divide-border-dark">
                        {list.rows.map((row) => (
                            <NotificationItem
                                key={row.id}
                                notification={row}
                                onMarkAsRead={() => void markRead(row)}
                                onDismiss={() => void dismiss(row)}
                                onNavigate={openLink}
                                dismissLabel={tCommon('dismiss')}
                                markReadLabel={t('markRead')}
                                mutedLabel={tMuted('badge')}
                                showFullMessage
                            />
                        ))}
                    </div>
                )}
            </section>

            {list.hasOlder && (
                <div className="mt-4 flex flex-col items-center gap-2">
                    {list.olderRead === 'failed' && (
                        <p role="alert" className="text-sm text-danger">
                            {t('olderFailed')}
                        </p>
                    )}
                    <Button
                        variant="secondary"
                        size="sm"
                        loading={isLoadingOlder}
                        disabled={isLoadingOlder}
                        onClick={() => void list.showOlder()}
                        data-testid="notifications-show-older"
                    >
                        {t('showOlder')}
                    </Button>
                </div>
            )}
        </div>
    );
}
