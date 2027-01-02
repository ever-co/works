'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
    CHANGELOG_LIMITS,
    isSafeInAppPath,
    type ChangelogCategory,
    type ChangelogEntryDto,
    type ChangelogListResponseDto,
} from '@ever-works/contracts/api';
import { EmptyState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { ChangelogFilterChips } from '@/components/whats-new/ChangelogFilterChips';
import { ChangelogList } from '@/components/whats-new/ChangelogList';
import { ChangelogMarkAll } from '@/components/whats-new/ChangelogMarkAll';
import { useChangelogFeed } from '@/components/whats-new/use-changelog-feed';
import { readWhatsNewView, whatsNewEntryHref } from '@/components/whats-new/whats-new-address';
import { useWhatsNewUnread } from '@/components/whats-new/whats-new-unread-context';
import { useRouter } from '@/i18n/navigation';

/** Spec FR-28 — how long the entry a link was opened for stays ringed. */
export const HIGHLIGHT_MS = 2000;

interface WhatsNewClientProps {
    /** `null` when the server could not load the updates. */
    initialPage: ChangelogListResponseDto | null;
    /** The slug of a link to an update this version does not have. */
    missingEntry: string | null;
    releaseNotesUrl: string;
}

/**
 * Writes the filter into the address without asking the server for the page
 * again: the list loads itself. `location.pathname` keeps an `/org/<slug>` prefix.
 */
function showInAddress(category: ChangelogCategory | null): void {
    const query = category ? `?category=${category}` : '';
    window.history.replaceState(null, '', `${window.location.pathname}${query}`);
}

/** Scrolls to the entry a link was opened for and rings it for a moment. */
function useLinkedEntry(entry: string | null): string | null {
    const [shownEntry, setShownEntry] = useState<string | null>(null);

    useEffect(() => {
        if (entry === null) {
            return undefined;
        }
        const title = document.getElementById(`whats-new-entry-${entry}`);
        title?.closest('article')?.scrollIntoView({ block: 'center' });
        const timer = setTimeout(() => setShownEntry(entry), HIGHLIGHT_MS);
        return () => clearTimeout(timer);
    }, [entry]);

    return entry === shownEntry ? null : entry;
}

/** What's new (AW-14) — the full page behind `/whats-new`. */
export function WhatsNewClient({
    initialPage,
    missingEntry,
    releaseNotesUrl,
}: WhatsNewClientProps) {
    const t = useTranslations('dashboard.whatsNew');
    const router = useRouter();
    const searchParams = useSearchParams();
    const view = readWhatsNewView(searchParams.get('category'), searchParams.get('entry'));
    const { unreadCount, setUnreadCount } = useWhatsNewUnread();
    const feed = useChangelogFeed({
        category: view.category,
        initialPage,
        onUnreadCountChange: setUnreadCount,
    });
    const isMissing = view.entry !== null && view.entry === missingEntry;
    const isReady = feed.status === 'ready';
    const hasLinkedEntry = isReady && !isMissing;
    const highlightedSlug = useLinkedEntry(hasLinkedEntry ? view.entry : null);

    const copyLink = async (entry: ChangelogEntryDto) => {
        try {
            const link = `${window.location.origin}${whatsNewEntryHref(entry.slug)}`;
            await navigator.clipboard.writeText(link);
            toast.success(t('page.linkCopied'));
        } catch {
            toast.error(t('page.copyFailed'));
        }
    };

    const followCta = (entry: ChangelogEntryDto) => {
        const href = entry.cta?.href;
        if (!isSafeInAppPath(href)) {
            return;
        }
        feed.markRead([entry.slug]);
        router.push(href);
    };

    if (isMissing) {
        return (
            <div data-testid="whats-new-unavailable">
                <PageHeader icon={Sparkles} title={t('title')} />
                <EmptyState
                    title={t('page.unavailable')}
                    action={{ label: t('page.seeAll'), onClick: () => showInAddress(null) }}
                />
            </div>
        );
    }

    const hasUnread = (unreadCount ?? 0) > 0 || feed.hasUnreadOnScreen;
    const isAtCap = !feed.hasMore && feed.entries.length >= CHANGELOG_LIMITS.listMax;

    return (
        <div data-testid="whats-new-page">
            <PageHeader
                icon={Sparkles}
                title={t('title')}
                subtitle={t('page.subtitle')}
                actions={
                    <ChangelogMarkAll
                        hasUnread={hasUnread}
                        busy={feed.markingAll}
                        confirmed={feed.markedAll}
                        onMarkAll={() => void feed.markAllRead()}
                    />
                }
            />
            <div className="max-w-3xl">
                <ChangelogFilterChips
                    value={view.category}
                    onChange={showInAddress}
                    categoriesWithEntries={feed.categoriesWithEntries}
                    hasRoomToWrap
                />
                <div className="mt-6">
                    <ChangelogList
                        status={feed.status}
                        entries={feed.entries}
                        readSlugs={feed.readSlugs}
                        activeCategory={view.category}
                        onRetry={feed.retry}
                        onClearFilter={() => showInAddress(null)}
                        onFollowCta={followCta}
                        trackEntry={feed.trackEntry}
                        showMonths
                        onCopyLink={(entry) => void copyLink(entry)}
                        highlightedSlug={highlightedSlug}
                    />
                </div>
                {isReady && feed.hasMore && (
                    <LoadMore status={feed.moreStatus} onLoadMore={() => void feed.loadMore()} />
                )}
                {isReady && isAtCap && <ListEnd releaseNotesUrl={releaseNotesUrl} />}
            </div>
        </div>
    );
}

interface LoadMoreProps {
    status: ReturnType<typeof useChangelogFeed>['moreStatus'];
    onLoadMore: () => void;
}

function LoadMore({ status, onLoadMore }: LoadMoreProps) {
    const t = useTranslations('dashboard.whatsNew');
    const hasFailed = status === 'failed';

    return (
        <div className="mt-6 flex flex-col items-center gap-2">
            {hasFailed && (
                <p role="alert" className="text-sm text-danger">
                    {t('error.title')}
                </p>
            )}
            <button
                type="button"
                onClick={onLoadMore}
                disabled={status === 'loading'}
                data-testid="whats-new-load-more"
                className="rounded-md border border-border px-4 py-2 text-sm font-medium text-text hover:bg-surface disabled:opacity-60 dark:border-border-dark dark:text-text-dark dark:hover:bg-surface-secondary-dark"
            >
                {hasFailed ? t('error.retry') : t('page.loadMore')}
            </button>
        </div>
    );
}

function ListEnd({ releaseNotesUrl }: { releaseNotesUrl: string }) {
    const t = useTranslations('dashboard.whatsNew');

    return (
        <p
            data-testid="whats-new-cap"
            className="mt-6 text-center text-sm text-text-secondary dark:text-text-secondary-dark"
        >
            {t('page.capReached', { count: CHANGELOG_LIMITS.listMax })}{' '}
            <a
                href={releaseNotesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary hover:underline dark:text-primary-dark"
            >
                {t('page.releaseNotes')}
            </a>
        </p>
    );
}
