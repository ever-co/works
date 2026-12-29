'use client';

import { useRouter } from '@/i18n/navigation';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { Notification } from '@/lib/api/notifications';
import {
    getNotifications,
    getUnreadNotificationCount,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    dismissNotification,
} from '@/app/actions/notifications';
import { toast } from 'sonner';
import { Bell, BellOff } from 'lucide-react';
import { LoadFailedNotice } from '@/components/common/LoadFailedNotice';
import { Tooltip } from '@/components/ui/tooltip';
import { NotificationItem } from '@/components/notifications/NotificationItem';
import { useNotificationWords } from '@/components/notifications/notification-words';
import { countsAsUnread } from '@/components/notifications/counts-as-unread';
import { isSafeNavTarget } from '@/components/notifications/safe-nav-target';
import {
    announceNotificationsChange,
    onNotificationsChange,
} from '@/components/notifications/notifications-changed';
import { notificationsHref } from '@/components/notifications/notifications-view';
import { HeaderCountBadge } from './HeaderCountBadge';
import { ROUTES } from '@/lib/constants';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

interface NotificationDropdownProps {
    className?: string;
}

const POLL_INTERVAL = 30000; // 30 seconds
const LATEST_NOTIFICATIONS = { limit: 20 };
const LATEST_MUTED_NOTIFICATIONS = { ...LATEST_NOTIFICATIONS, silentOnly: true };

export function NotificationDropdown({ className }: NotificationDropdownProps) {
    const t = useTranslations('dashboard.header');
    const tPage = useTranslations('dashboard.notificationsPage');
    const tMuted = useTranslations('dashboard.mutedNotifications');
    const tCommon = useTranslations('common.ui');
    const wordsOf = useNotificationWords();
    const answerOf = useAnswerOf();
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(false);
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [showsMuted, setShowsMuted] = useState(false);
    // The filter on screen, for an answer that arrives after it was changed.
    const showsMutedRef = useRef(false);
    const [hasReadFailed, setHasReadFailed] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // EW-602: track unread count and last-seen notification id across polls so
    // we can surface a toast when a new ai_credits (budget alert) notification
    // arrives without requiring the user to open the bell dropdown. Refs keep
    // the latest values without re-creating the polling effect on every render.
    const lastUnreadCountRef = useRef(0);
    const lastSeenNotificationIdRef = useRef<string | null>(null);
    const hasInitializedSeenRef = useRef(false);

    const fetchNotifications = useCallback(async () => {
        try {
            const result = await getNotifications(
                showsMuted ? LATEST_MUTED_NOTIFICATIONS : LATEST_NOTIFICATIONS,
            );
            if (showsMutedRef.current !== showsMuted) return;
            const wasRead = result.success && result.notifications !== undefined;
            setHasReadFailed(!wasRead);
            if (result.success && result.notifications) {
                setNotifications(result.notifications);
            }
        } catch (error) {
            console.error('Failed to fetch notifications:', error);
            if (showsMutedRef.current !== showsMuted) return;
            setHasReadFailed(true);
        }
    }, [showsMuted]);

    // Returns the freshly-fetched count so the polling effect can compare
    // previous-vs-current without racing the React commit (the
    // `setUnreadCount` write isn't visible synchronously).
    const fetchUnreadCount = useCallback(async (): Promise<number | null> => {
        try {
            const result = await getUnreadNotificationCount();
            if (result.success && result.count !== undefined) {
                setUnreadCount(result.count);
                return result.count;
            }
            return null;
        } catch (error) {
            console.error('Failed to fetch unread count:', error);
            return null;
        }
    }, []);

    // EW-602: when unread count grows between polls, fetch the latest
    // notifications and surface a toast for any new ai_credits entries
    // since the last seen id. The first poll only seeds the baseline so
    // pre-existing unread alerts don't toast on every page load.
    const surfaceNewAiCreditsToasts = useCallback(async () => {
        try {
            const result = await getNotifications({ limit: 10 });
            if (!result.success || !result.notifications) return;
            const fresh = result.notifications;

            if (!hasInitializedSeenRef.current) {
                lastSeenNotificationIdRef.current = fresh[0]?.id ?? null;
                hasInitializedSeenRef.current = true;
                return;
            }

            const lastSeenId = lastSeenNotificationIdRef.current;
            const newOnes: typeof fresh = [];
            for (const n of fresh) {
                if (n.id === lastSeenId) break;
                newOnes.push(n);
            }
            lastSeenNotificationIdRef.current = fresh[0]?.id ?? lastSeenId;

            for (const n of newOnes.reverse()) {
                if (n.category !== 'ai_credits' || n.isRead) continue;
                const fire = n.type === 'error' ? toast.error : toast.warning;
                const words = wordsOf(n);
                fire(words.title, { description: words.message });
            }
        } catch (error) {
            console.error('Failed to fetch notifications for toast surfacing:', error);
        }
    }, [wordsOf]);

    // Initial load and polling
    useEffect(() => {
        const updateUnreadCount = async () => {
            const previous = lastUnreadCountRef.current;
            const current = await fetchUnreadCount();
            if (current === null) return;
            lastUnreadCountRef.current = current;
            if (current > previous || !hasInitializedSeenRef.current) {
                await surfaceNewAiCreditsToasts();
            }
        };

        void updateUnreadCount();
        const interval = setInterval(() => {
            void updateUnreadCount();
        }, POLL_INTERVAL);
        return () => clearInterval(interval);
    }, [fetchUnreadCount, surfaceNewAiCreditsToasts]);

    // The page of all notifications reads and dismisses the same rows.
    useEffect(
        () => onNotificationsChange('page', () => void fetchUnreadCount()),
        [fetchUnreadCount],
    );

    const loadNotifications = useCallback(async () => {
        setIsLoading(true);
        try {
            await fetchNotifications();
        } finally {
            if (showsMutedRef.current === showsMuted) setIsLoading(false);
        }
    }, [fetchNotifications, showsMuted]);

    // Fetch notifications when dropdown opens
    useEffect(() => {
        if (isOpen) void loadNotifications();
    }, [isOpen, loadNotifications]);

    const showMuted = (muted: boolean) => {
        if (muted === showsMutedRef.current) return;
        showsMutedRef.current = muted;
        setShowsMuted(muted);
        setNotifications([]);
        setHasReadFailed(false);
    };

    const toggleOpen = () => {
        setIsOpen(!isOpen);
        showMuted(false);
    };

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isOpen]);

    const handleMarkAsRead = async (notificationId: string) => {
        const result = await answerOf(markNotificationAsRead(notificationId), { canRepeat: true });
        if (result.success) {
            setNotifications((prev) =>
                prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n)),
            );
            const notification = notifications.find((n) => n.id === notificationId);
            if (!notification?.isSilent) {
                setUnreadCount((prev) => Math.max(0, prev - 1));
            }
            announceNotificationsChange('bell', { kind: 'read', id: notificationId });
        }
    };

    const handleMarkAllAsRead = async () => {
        const result = await answerOf(markAllNotificationsAsRead(), { canRepeat: true });
        if (result.success) {
            setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
            setUnreadCount(0);
            announceNotificationsChange('bell', { kind: 'allRead' });
        } else if (result.error) {
            toast.error(result.error);
        }
    };

    const handleDismiss = async (notificationId: string) => {
        const result = await answerOf(dismissNotification(notificationId), { canRepeat: true });
        if (result.success) {
            setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
            const notification = notifications.find((n) => n.id === notificationId);
            if (notification && countsAsUnread(notification)) {
                setUnreadCount((prev) => Math.max(0, prev - 1));
            }
            announceNotificationsChange('bell', { kind: 'dismissed', id: notificationId });
        } else {
            toast.error(result.error || t('notifications.dismissFailed'));
        }
    };

    const allNotificationsHref = notificationsHref({
        unreadOnly: false,
        category: null,
        mutedOnly: showsMuted,
    });

    // After a failure the line about it stays while the list is read again.
    const showsSpinner = isLoading && !hasReadFailed;
    const isEmpty = !isLoading && !hasReadFailed && notifications.length === 0;
    const showsRows = !showsSpinner && notifications.length > 0;

    const emptyText = (): string => {
        if (showsMuted) return tMuted('empty');
        return t('notifications.empty');
    };

    const handleNavigate = (url: string) => {
        setIsOpen(false);
        // Security: only navigate to same-origin/relative targets to prevent open redirect.
        if (!isSafeNavTarget(url)) return;
        router.push(url);
    };

    return (
        <div className={cn('relative', className)} ref={dropdownRef}>
            <Tooltip content={t('notifications.title')} position="bottom" isOff={isOpen}>
                <button
                    type="button"
                    onClick={toggleOpen}
                    aria-label={t('notifications.title')}
                    aria-expanded={isOpen}
                    className={cn(
                        'p-1 rounded-md relative cursor-pointer',
                        'text-text-secondary dark:text-text-secondary-dark',
                        'hover:text-text dark:hover:text-text-dark',
                        'hover:bg-surface dark:hover:bg-surface-secondary-dark',
                    )}
                >
                    <Bell className="w-3.5 h-3.5" aria-hidden="true" />

                    <HeaderCountBadge count={unreadCount} max={99} />
                </button>
            </Tooltip>

            {isOpen && (
                <div
                    data-testid="notification-panel"
                    className={cn(
                        'fixed inset-x-4 mt-2 rounded-lg shadow-lg z-50',
                        'sm:absolute sm:inset-x-auto sm:end-0 sm:w-96',
                        'bg-white dark:bg-surface-dark',
                        'border border-border dark:border-border-dark',
                    )}
                >
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 border-b border-border dark:border-border-dark">
                        <h3 className="text-sm font-semibold text-text dark:text-text-dark">
                            {t('notifications.title')}
                            {unreadCount > 0 && (
                                <span className="ms-2 text-xs font-normal text-text-muted dark:text-text-muted-dark">
                                    {t('notifications.unreadCount', { count: unreadCount })}
                                </span>
                            )}
                        </h3>
                        <div className="flex items-center gap-3">
                            {unreadCount > 0 && (
                                <button
                                    onClick={handleMarkAllAsRead}
                                    className="text-xs text-primary dark:text-primary-dark hover:underline"
                                >
                                    {t('notifications.markAllRead')}
                                </button>
                            )}
                            <button
                                type="button"
                                aria-pressed={showsMuted}
                                onClick={() => showMuted(!showsMuted)}
                                className={cn(
                                    'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs cursor-pointer',
                                    showsMuted
                                        ? 'border-primary text-primary dark:border-primary-dark dark:text-primary-dark'
                                        : 'border-border text-text-secondary hover:bg-surface dark:border-border-dark dark:text-text-secondary-dark dark:hover:bg-white/4',
                                )}
                            >
                                <BellOff className="h-3 w-3" aria-hidden="true" />
                                {tMuted('filter')}
                            </button>
                        </div>
                    </div>

                    <div className="max-h-96 overflow-y-auto">
                        {hasReadFailed && (
                            <LoadFailedNotice
                                text={t('notifications.fetchFailed')}
                                onRetry={() => void loadNotifications()}
                                isRetrying={isLoading}
                                className="rounded-none border-x-0 border-t-0"
                            />
                        )}
                        {showsSpinner && (
                            <div className="p-8 flex items-center justify-center">
                                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                            </div>
                        )}
                        {isEmpty && (
                            <div className="p-8 text-center">
                                <Bell
                                    className="w-12 h-12 mx-auto text-text-muted dark:text-text-muted-dark mb-3"
                                    strokeWidth={1.5}
                                />
                                <p className="text-sm text-text-muted dark:text-text-muted-dark">
                                    {emptyText()}
                                </p>
                            </div>
                        )}
                        {showsRows && (
                            <div className="divide-y divide-border dark:divide-border-dark">
                                {notifications.map((notification) => (
                                    <NotificationItem
                                        key={notification.id}
                                        notification={notification}
                                        onMarkAsRead={handleMarkAsRead}
                                        onDismiss={handleDismiss}
                                        onNavigate={handleNavigate}
                                        dismissLabel={tCommon('dismiss')}
                                        mutedLabel={tMuted('badge')}
                                    />
                                ))}
                            </div>
                        )}
                    </div>

                    {/* AW-13 — the way from the bell to choosing what reaches you. */}
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border p-2 dark:border-border-dark">
                        <a
                            href={allNotificationsHref}
                            onClick={(e) => {
                                e.preventDefault();
                                handleNavigate(allNotificationsHref);
                            }}
                            className="text-xs text-primary dark:text-primary-dark hover:underline"
                        >
                            {tPage('openAll')}
                        </a>
                        <a
                            href={ROUTES.DASHBOARD_SETTINGS_NOTIFICATIONS}
                            onClick={(e) => {
                                e.preventDefault();
                                handleNavigate(ROUTES.DASHBOARD_SETTINGS_NOTIFICATIONS);
                            }}
                            className="text-xs text-primary dark:text-primary-dark hover:underline"
                        >
                            {t('notifications.settingsLink')}
                        </a>
                    </div>
                </div>
            )}
        </div>
    );
}
