'use client';

import { useTranslations } from 'next-intl';

interface ChangelogMarkAllProps {
    /** Nothing unread leaves the button out. */
    hasUnread: boolean;
    busy: boolean;
    /** Shows the "All caught up" confirmation in place of the button. */
    confirmed: boolean;
    onMarkAll: () => void;
}

/** What's new (AW-14) — "Mark all as read", or for a moment its confirmation. */
export function ChangelogMarkAll({ hasUnread, busy, confirmed, onMarkAll }: ChangelogMarkAllProps) {
    const t = useTranslations('dashboard.whatsNew');

    if (confirmed) {
        return (
            <span
                role="status"
                className="text-xs text-text-secondary dark:text-text-secondary-dark"
            >
                {t('markedAllRead')}
            </span>
        );
    }
    if (!hasUnread) return null;
    return (
        <button
            type="button"
            onClick={onMarkAll}
            disabled={busy}
            data-testid="whats-new-mark-all"
            className="text-xs font-medium text-primary hover:underline disabled:opacity-60 dark:text-primary-dark"
        >
            {t('markAllRead')}
        </button>
    );
}
