'use client';

import { BellOff, Check, X } from 'lucide-react';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import { TextArrow } from '@/components/ui/text-arrow';
import type { Notification } from '@/lib/api/notifications';
import { cn } from '@/lib/utils/cn';
import { NOTIFICATION_TYPE_STYLES } from '@/lib/utils/notification-styles';
import { useNotificationWords } from './notification-words';

export function NotificationItem({
    notification,
    onMarkAsRead,
    onDismiss,
    onNavigate,
    dismissLabel,
    markReadLabel,
    mutedLabel,
    showFullMessage = false,
}: {
    notification: Notification;
    onMarkAsRead: (id: string) => void;
    onDismiss: (id: string) => void;
    onNavigate: (url: string) => void;
    dismissLabel: string;
    /** Adds a button that marks the row read without following its link. */
    markReadLabel?: string;
    /** Marks a notification that was written while In-app was off for its event. */
    mutedLabel?: string;
    /** The bell cuts a message after two lines; the page of all notifications does not. */
    showFullMessage?: boolean;
}) {
    const styles = NOTIFICATION_TYPE_STYLES[notification.type];
    const relativeTimeText = useRelativeTimeText();
    const words = useNotificationWords()(notification);
    const TypeIcon = styles.icon;
    const isMarkedMuted = Boolean(mutedLabel) && notification.isSilent === true;
    const offersMarkRead = Boolean(markReadLabel) && !notification.isRead;

    const handleClick = () => {
        if (!notification.isRead) {
            onMarkAsRead(notification.id);
        }
        if (notification.actionUrl) {
            onNavigate(notification.actionUrl);
        }
    };

    return (
        <div
            className={cn(
                'p-3 cursor-pointer transition-colors border-s-2',
                !notification.isRead
                    ? [styles.dropdown.bg, styles.dropdown.border]
                    : 'bg-transparent border-s-transparent',
                'hover:bg-gray-50 dark:hover:bg-white/4',
            )}
            onClick={handleClick}
        >
            <div className="flex items-start gap-3">
                <div className="flex-shrink-0 mt-0.5">
                    <TypeIcon className={cn('w-4 h-4', styles.iconColor)} />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                        <p
                            className={cn(
                                'text-sm font-medium',
                                !notification.isRead
                                    ? 'text-text dark:text-text-dark'
                                    : 'text-text-secondary dark:text-text-secondary-dark',
                            )}
                        >
                            {words.title}
                        </p>
                        <div className="flex flex-shrink-0 items-start gap-1">
                            {offersMarkRead && (
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onMarkAsRead(notification.id);
                                    }}
                                    className="flex-shrink-0 p-1 cursor-pointer rounded hover:bg-gray-200 dark:hover:bg-white/10"
                                    aria-label={markReadLabel}
                                    title={markReadLabel}
                                >
                                    <Check className="w-4 h-4 text-text-muted dark:text-text-muted-dark" />
                                </button>
                            )}
                            {!notification.isPersistent && (
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onDismiss(notification.id);
                                    }}
                                    className="flex-shrink-0 p-1 cursor-pointer rounded hover:bg-gray-200 dark:hover:bg-white/10"
                                    aria-label={dismissLabel}
                                    title={dismissLabel}
                                >
                                    <X className="w-4 h-4 text-text-muted dark:text-text-muted-dark" />
                                </button>
                            )}
                        </div>
                    </div>
                    <p
                        dir="auto"
                        className={cn(
                            'text-xs text-text-secondary dark:text-text-secondary-dark mt-1',
                            showFullMessage ? 'whitespace-pre-line break-words' : 'line-clamp-2',
                        )}
                    >
                        {words.message}
                    </p>
                    <div className="flex items-center justify-between mt-2">
                        <span className="flex items-center gap-2 text-xs text-text-muted dark:text-text-muted-dark">
                            {relativeTimeText(notification.createdAt)}
                            {isMarkedMuted && (
                                <span className="inline-flex items-center gap-1">
                                    <BellOff className="h-3 w-3" aria-hidden="true" />
                                    {mutedLabel}
                                </span>
                            )}
                        </span>
                        {notification.actionUrl && words.actionLabel && (
                            // Its click reaches the row, which marks it read and opens the link.
                            <button
                                type="button"
                                className="cursor-pointer text-end text-xs font-medium text-primary dark:text-primary-dark"
                            >
                                {words.actionLabel} <TextArrow />
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
