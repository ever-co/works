'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buildDecisionsHref } from '@/lib/api/inbox.shared';
import { cn } from '@/lib/utils/cn';

/**
 * The Inbox's top-level views. `decisions` (My Decisions) is the same
 * items read as a ranked decision queue; it is a view of the Inbox, not a
 * second place to look.
 */
export type InboxView = 'active' | 'archived' | 'decisions';

const TAB_ORDER: readonly InboxView[] = ['active', 'decisions', 'archived'];

const TAB_HREF: Record<InboxView, string> = {
    active: '/inbox',
    decisions: buildDecisionsHref({ tab: 'open' }),
    archived: '/inbox?view=archived',
};

const SWITCH_CLASS =
    'flex w-fit flex-wrap items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5 dark:border-border-dark dark:bg-surface-dark';

/** One choice of a switch, drawn as on the Tasks page. */
function SwitchLink({
    href,
    isOpen,
    testId,
    children,
}: {
    href: string;
    isOpen: boolean;
    testId: string;
    children: ReactNode;
}) {
    return (
        <Link
            href={href}
            aria-current={isOpen && 'page'}
            data-testid={testId}
            className={cn(
                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-all duration-150',
                isOpen &&
                    'bg-card text-text shadow-sm dark:bg-card-primary-dark dark:text-text-dark',
                !isOpen &&
                    'text-text-muted hover:text-text-secondary dark:text-text-muted-dark dark:hover:text-text-secondary-dark',
            )}
        >
            {children}
        </Link>
    );
}

/**
 * Self-build slice AU — the "From your fleet" filter of the Active and
 * Archived views: only what runs on the owner's own machines asked or
 * reported (`sourceType: fleet-run`). A link pair rather than state, so a
 * filtered Inbox is linkable and the 30s poll (a `router.refresh()` of the
 * same URL) keeps the filter.
 */
export function inboxSourceHref(view: Exclude<InboxView, 'decisions'>, fleetOnly: boolean): string {
    const params = new URLSearchParams();
    if (view === 'archived') params.set('view', 'archived');
    if (fleetOnly) params.set('source', 'fleet');
    const qs = params.toString();
    return qs ? `/inbox?${qs}` : '/inbox';
}

export function InboxSourceFilter({
    view,
    fleetOnly,
}: {
    view: Exclude<InboxView, 'decisions'>;
    fleetOnly: boolean;
}) {
    const t = useTranslations('dashboard.inbox.sourceFilter');
    return (
        <div
            className="mb-4 flex flex-wrap items-center gap-2 text-xs"
            role="group"
            aria-label={t('label')}
            data-testid="inbox-source-filter"
        >
            <span className="text-text-secondary dark:text-text-secondary-dark">{t('label')}</span>
            <div className={SWITCH_CLASS}>
                <SwitchLink
                    href={inboxSourceHref(view, false)}
                    isOpen={!fleetOnly}
                    testId="inbox-source-all"
                >
                    {t('all')}
                </SwitchLink>
                <SwitchLink
                    href={inboxSourceHref(view, true)}
                    isOpen={fleetOnly}
                    testId="inbox-source-fleet"
                >
                    {t('fleet')}
                </SwitchLink>
            </div>
        </div>
    );
}

/**
 * The Active / My Decisions / Archived switch at the top of `/inbox`.
 *
 * `fleetOnly` (self-build slice AU, review): the "From your fleet" filter
 * applies to Active and Archived alike, so switching between those two
 * keeps it; My Decisions has its own filters and is left as it was.
 */
export function InboxTabs({ view, fleetOnly = false }: { view: InboxView; fleetOnly?: boolean }) {
    const t = useTranslations('dashboard.inbox');
    return (
        <nav className={cn(SWITCH_CLASS, 'mb-4')} aria-label={t('title')}>
            {TAB_ORDER.map((tab) => (
                <SwitchLink
                    key={tab}
                    href={tab === 'decisions' ? TAB_HREF[tab] : inboxSourceHref(tab, fleetOnly)}
                    isOpen={view === tab}
                    testId={`inbox-tab-${tab}`}
                >
                    {t(`tabs.${tab}`)}
                </SwitchLink>
            ))}
        </nav>
    );
}
