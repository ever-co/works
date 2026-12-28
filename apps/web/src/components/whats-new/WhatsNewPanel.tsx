'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from '@headlessui/react';
import { X } from 'lucide-react';
import type { ChangelogCategory, ChangelogEntryDto } from '@ever-works/contracts/api';
import { isSafeInAppPath } from '@ever-works/contracts/api';
import { cn } from '@/lib/utils/cn';
// Workspace-aware: an in-product call-to-action keeps the reader in the
// Organization they are viewing.
import { Link, useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { ChangelogList } from './ChangelogList';
import { ChangelogFilterChips } from './ChangelogFilterChips';
import { ChangelogMarkAll } from './ChangelogMarkAll';
import { useChangelogFeed } from './use-changelog-feed';

export { MARKED_ALL_CONFIRMATION_MS } from './use-changelog-feed';

interface WhatsNewPanelProps {
    open: boolean;
    onClose: () => void;
    /** The top-bar count; `null` when unknown. Drives the subheading. */
    unreadCount: number | null;
    /** Report a fresh count (or `null` when it became unknown) back to the shell. */
    onUnreadCountChange: (count: number | null) => void;
}

/**
 * What's new (AW-14) — the product changelog slide-over.
 *
 * Built on the same Headless UI `Dialog` + `Transition` slide-over as the
 * Help drawer, so it inherits the focus trap, Escape-to-close and focus
 * restoration to the control that opened it (spec FR-51). It opens only when
 * the reader asks (spec FR-30) and never navigates (spec FR-29).
 *
 * The body mounts only while the panel is open, so the entry list is fetched
 * on open rather than with the shell (spec FR-26, FR-31), the filter resets
 * to All on every open (spec FR-35), and closing flushes any pending read
 * marks.
 */
export function WhatsNewPanel({
    open,
    onClose,
    unreadCount,
    onUnreadCountChange,
}: WhatsNewPanelProps) {
    const t = useTranslations('dashboard.whatsNew');
    const count = typeof unreadCount === 'number' && unreadCount > 0 ? unreadCount : 0;
    // An unknown count (the shell could not fetch it, or the list failed) says
    // nothing rather than claiming the reader is caught up.
    const subtitle =
        unreadCount === null
            ? null
            : count === 0
              ? t('subtitleCaughtUp')
              : count === 1
                ? t('subtitleUnreadOne')
                : t('subtitleUnread', { count });

    return (
        <Transition show={open}>
            <Dialog onClose={onClose} className="relative z-50" data-testid="whats-new-panel">
                <TransitionChild
                    enter="ease-out duration-300"
                    enterFrom="opacity-0"
                    enterTo="opacity-100"
                    leave="ease-in duration-200"
                    leaveFrom="opacity-100"
                    leaveTo="opacity-0"
                >
                    <div className="fixed inset-0 bg-black/50 dark:bg-black/70" />
                </TransitionChild>

                <div className="fixed inset-0 overflow-hidden">
                    <div className="absolute inset-0 overflow-hidden">
                        <div className="pointer-events-none fixed inset-y-0 end-0 flex max-w-full sm:ps-10">
                            <TransitionChild
                                enter="transform transition ease-in-out duration-300"
                                enterFrom="translate-x-full rtl:-translate-x-full"
                                enterTo="translate-x-0"
                                leave="transform transition ease-in-out duration-200"
                                leaveFrom="translate-x-0"
                                leaveTo="translate-x-full rtl:-translate-x-full"
                            >
                                <DialogPanel className="pointer-events-auto w-screen sm:w-[420px]">
                                    <div
                                        className={cn(
                                            'flex h-full flex-col overflow-y-auto',
                                            'bg-white dark:bg-surface-dark',
                                            'shadow-xl',
                                        )}
                                    >
                                        <div
                                            className={cn(
                                                'sticky top-0 z-10 px-6 pt-4 pb-3',
                                                'bg-white/90 dark:bg-surface-dark/90 backdrop-blur',
                                                'border-b border-border dark:border-border-dark',
                                            )}
                                        >
                                            <div className="flex items-center justify-between">
                                                <DialogTitle
                                                    tabIndex={-1}
                                                    autoFocus
                                                    className={cn(
                                                        'text-base font-semibold outline-none',
                                                        'text-text dark:text-text-dark',
                                                    )}
                                                >
                                                    {t('title')}
                                                </DialogTitle>
                                                <button
                                                    type="button"
                                                    onClick={onClose}
                                                    aria-label={t('close')}
                                                    className={cn(
                                                        'p-2 rounded-md transition-colors',
                                                        'text-text-secondary dark:text-text-secondary-dark',
                                                        'hover:text-text dark:hover:text-text-dark',
                                                        'hover:bg-surface dark:hover:bg-surface-secondary-dark',
                                                    )}
                                                >
                                                    <X className="w-5 h-5" aria-hidden="true" />
                                                </button>
                                            </div>
                                            <p
                                                className="mt-1 min-h-4 text-xs text-text-secondary dark:text-text-secondary-dark"
                                                data-testid="whats-new-subtitle"
                                            >
                                                {subtitle}
                                            </p>
                                        </div>

                                        <WhatsNewPanelBody
                                            onClose={onClose}
                                            unreadCount={count}
                                            onUnreadCountChange={onUnreadCountChange}
                                        />
                                    </div>
                                </DialogPanel>
                            </TransitionChild>
                        </div>
                    </div>
                </div>
            </Dialog>
        </Transition>
    );
}

interface WhatsNewPanelBodyProps {
    onClose: () => void;
    unreadCount: number;
    onUnreadCountChange: (count: number | null) => void;
}

/** The part of the panel that lives only while it is open. */
function WhatsNewPanelBody({ onClose, unreadCount, onUnreadCountChange }: WhatsNewPanelBodyProps) {
    const t = useTranslations('dashboard.whatsNew');
    const router = useRouter();
    const [category, setCategory] = useState<ChangelogCategory | null>(null);
    const feed = useChangelogFeed({ category, onUnreadCountChange });

    const handleFollowCta = (entry: ChangelogEntryDto) => {
        const href = entry.cta?.href;
        if (!isSafeInAppPath(href)) {
            return;
        }
        // Spec FR-42 — marked read immediately, flushed as the panel unmounts.
        feed.markRead([entry.slug]);
        onClose();
        router.push(href);
    };

    return (
        <div className="flex flex-1 flex-col px-6 py-4">
            <ChangelogFilterChips
                value={category}
                onChange={setCategory}
                categoriesWithEntries={feed.categoriesWithEntries}
            />
            <div className="mt-2 flex min-h-7 items-center justify-end">
                <ChangelogMarkAll
                    hasUnread={unreadCount > 0 || feed.hasUnreadOnScreen}
                    busy={feed.markingAll}
                    confirmed={feed.markedAll}
                    onMarkAll={() => void feed.markAllRead()}
                />
            </div>
            <div className="mt-2">
                <ChangelogList
                    status={feed.status}
                    entries={feed.entries}
                    readSlugs={feed.readSlugs}
                    activeCategory={category}
                    onRetry={feed.retry}
                    onClearFilter={() => setCategory(null)}
                    onFollowCta={handleFollowCta}
                    trackEntry={feed.trackEntry}
                />
            </div>
            <div className="mt-6 flex justify-center">
                <Link
                    href={ROUTES.DASHBOARD_WHATS_NEW}
                    onClick={onClose}
                    data-testid="whats-new-see-all"
                    className="text-sm font-medium text-primary hover:underline dark:text-primary-dark"
                >
                    {t('page.seeAll')}
                </Link>
            </div>
        </div>
    );
}
