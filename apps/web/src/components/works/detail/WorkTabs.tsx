'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils/cn';
import { ROUTES } from '@/lib/constants';
import { getWorkPart } from '@/lib/utils/work-route';
import { withoutWorkspacePrefix } from '@/lib/workspace-scope';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { Work } from '@/lib/api';
import { useWorkDetail, useWorkPermissions } from './WorkDetailContext';
import { revealInStrip } from './shared/reveal-in-strip';
import {
    getWorkCapabilities,
    isAppWorkKind,
    isRepositoryWorkKind,
    workKindHasRepository,
    type AppRepositoryMode,
} from '@ever-works/contracts';

interface WorkTabsProps {
    work: Work;
    /**
     * APW-02 T30 (Resolution R-8) — how this App Work's repository relates to
     * upstream: `fork`, `private-copy` or `link`.
     *
     * The relation lives in the Upstream state row, not on the Work
     * (`packages/agent/src/entities/work-upstream-state.entity.ts:98-102`;
     * `GET /api/works/:id/upstream` is its only reader), so the Work detail
     * layout reads it once for kind `app` and passes it down. `undefined` means
     * "not read" — a non-`app` Work is never asked — and withholds the tab.
     */
    appRelation?: AppRepositoryMode | null;
}

function revealActiveTab(strip: HTMLElement) {
    const activeTab = strip.querySelector('[aria-current="page"]');
    if (activeTab) {
        revealInStrip(strip, activeTab);
    }
}

function currentPageMarker(isActive: boolean): 'page' | undefined {
    if (isActive) {
        return 'page';
    }
    return undefined;
}

export function WorkTabs({ work, appRelation }: WorkTabsProps) {
    const t = useTranslations('dashboard.workDetail.tabs');
    const tUpstream = useTranslations('dashboard.workDetail.upstream');
    const tTooltip = useTranslations('dashboard.workDetail.tabs.tooltips');
    const pathname = withoutWorkspacePrefix(usePathname());
    const openPart = getWorkPart(pathname);
    const { config } = useWorkDetail();
    const permissions = useWorkPermissions();
    const { items: itemsCapability, kb: hasKnowledgeBase } = getWorkCapabilities(work.kind);
    // A Project has none: nothing to generate, and no pull request to show.
    const hasRepository = workKindHasRepository(work.kind);

    const tabs = [
        {
            name: t('overview'),
            tooltip: undefined as string | undefined,
            href: ROUTES.DASHBOARD_WORK(work.id),
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                    />
                </svg>
            ),
            isActive: pathname.endsWith(`/works/${work.id}`),
        },
        {
            name: t('activity'),
            tooltip: tTooltip('activity'),
            href: ROUTES.DASHBOARD_WORK_ACTIVITY(work.id),
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M3 12h3l3-9 6 18 3-9h3"
                    />
                </svg>
            ),
            isActive: openPart === 'activity',
        },
        {
            // Kind-aware: a directory has "Items", a blog has "Posts", a
            // website has "Pages", and a landing page has none of the above —
            // the tab disappears rather than showing an empty list that can
            // never be filled. The route stays mounted and reachable by URL.
            name: t(itemsCapability.labelKey),
            tooltip: undefined as string | undefined,
            href: `${ROUTES.DASHBOARD_WORK(work.id)}/items`,
            visible: itemsCapability.enabled,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4 6h16M4 10h16M4 14h16M4 18h16"
                    />
                </svg>
            ),
            isActive: openPart === 'items',
        },
        {
            // A landing page has no Items tab at all, so this is where its text is edited.
            name: t('homePage'),
            tooltip: tTooltip('homePage'),
            href: ROUTES.DASHBOARD_WORK_HOME_PAGE(work.id),
            visible: getWorkCapabilities(work.kind).homePageCopy,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM4 9h16M8 13h8M8 16h5"
                    />
                </svg>
            ),
            isActive: openPart === 'home-page',
        },
        {
            // The `/works/[id]/tasks` route already existed but was never
            // reachable from the tab strip.
            name: t('tasks'),
            tooltip: tTooltip('tasks'),
            href: `${ROUTES.DASHBOARD_WORK(work.id)}/tasks`,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
                    />
                </svg>
            ),
            isActive: openPart === 'tasks',
        },
        {
            // Wave 7 feature h — open PRs across the Work's repos, with
            // the diff + agent review view. The listing endpoint shipped
            // with no web caller; this tab is the caller.
            name: t('pullRequests'),
            tooltip: tTooltip('pullRequests'),
            href: ROUTES.DASHBOARD_WORK_PULL_REQUESTS(work.id),
            visible: hasRepository,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M6 3v12m0 0a3 3 0 103 3M6 15a3 3 0 113-3m9 3V9a3 3 0 00-3-3h-3m0 0l3-3m-3 3l3 3"
                    />
                </svg>
            ),
            isActive: openPart === 'pull-requests',
        },
        {
            name: t('kb'),
            tooltip: tTooltip('kb'),
            href: ROUTES.DASHBOARD_WORK_KB(work.id),
            visible: hasKnowledgeBase,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                    />
                </svg>
            ),
            isActive: openPart === 'kb',
        },
        {
            name: t('generator'),
            tooltip: tTooltip('generator'),
            href: `${ROUTES.DASHBOARD_WORK(work.id)}/generator`,
            // A Repository Work has no content pipeline: every generator
            // action (and every schedule tick) ends in the API's 400 for
            // the kind, so the tab is not offered. A kind test rather than
            // `items.enabled` — a Landing Page has no Items tab but still
            // generates its pages.
            // An App Work (APW-01 T24, spec S10) has nothing to generate either:
            // its code is somebody else's repository, built and deployed as is.
            visible:
                permissions.canGenerate &&
                hasRepository &&
                !isRepositoryWorkKind(work.kind) &&
                !isAppWorkKind(work.kind),
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 10V3L4 14h7v7l9-11h-7z"
                    />
                </svg>
            ),
            isActive: openPart === 'generator',
        },
        {
            // APW-02 T30 (Resolution R-8, FR-59) — the ONE Upstream tab. It is
            // offered to an App Work whose repository has an upstream at all
            // (`fork` or `private-copy`); a linked App Work has none (FR-44), and
            // no other kind has the state row. APW-09 adds its "Upstream pull
            // requests" section *inside* this tab, never as a second tab.
            name: tUpstream('tabName'),
            tooltip: undefined as string | undefined,
            href: ROUTES.DASHBOARD_WORK_UPSTREAM(work.id),
            visible:
                work.kind === 'app' && (appRelation === 'fork' || appRelation === 'private-copy'),
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M7 16V4m0 0L4 7m3-3l3 3m7 4v12m0 0l3-3m-3 3l-3-3"
                    />
                </svg>
            ),
            isActive: openPart === 'upstream',
        },
        {
            // APW-05 T25–T28 — the Builds tab: every Build of the App Work's
            // repository, the drawer, and **Start build**. Only an App Work has
            // Builds; every other kind never shows the tab.
            name: t('builds'),
            tooltip: tTooltip('builds'),
            href: ROUTES.DASHBOARD_WORK_BUILDS(work.id),
            visible: getWorkCapabilities(work.kind).builds,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
                    />
                </svg>
            ),
            isActive: openPart === 'builds',
        },
        {
            name: t('skills'),
            tooltip: undefined as string | undefined,
            href: ROUTES.DASHBOARD_WORK_SKILLS(work.id),
            // The API lets only the owner of a Work attach Skills to it.
            visible: permissions.isOwner,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 3l1.9 5.1a3 3 0 001.8 1.8L21 12l-5.3 2.1a3 3 0 00-1.8 1.8L12 21l-1.9-5.1a3 3 0 00-1.8-1.8L3 12l5.3-2.1a3 3 0 001.8-1.8L12 3z"
                    />
                </svg>
            ),
            isActive: openPart === 'skills',
        },
        {
            name: t('plugins'),
            tooltip: undefined as string | undefined,
            href: ROUTES.DASHBOARD_WORK_PLUGINS(work.id),
            visible: permissions.canAccessSettings,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"
                    />
                </svg>
            ),
            isActive: openPart === 'plugins',
        },
        {
            name: t('deploy'),
            tooltip: tTooltip('deploy'),
            href: `${ROUTES.DASHBOARD_WORK(work.id)}/deploy`,
            // An App Work has no generated config — its Deploy tab is the App
            // branch (APW-06 T37: target card, connect dialog, Deploy now).
            visible: (Boolean(config) || isAppWorkKind(work.kind)) && permissions.canDeploy,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M7 16l-4-4m0 0l4-4m-4 4h18M17 8l4 4m0 0l-4 4m4-4H3"
                    />
                </svg>
            ),
            isActive: openPart === 'deploy',
        },
        {
            name: t('settings'),
            tooltip: undefined as string | undefined,
            href: `${ROUTES.DASHBOARD_WORK(work.id)}/settings`,
            visible: permissions.canAccessSettings,
            icon: (
                <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                    />
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                </svg>
            ),
            isActive: openPart === 'settings',
        },
    ].filter((tab) => tab.visible !== false);

    const stripRef = useRef<HTMLDivElement>(null);
    const activeHref = tabs.find((tab) => tab.isActive)?.href;
    const visibleTabsKey = tabs.map((tab) => tab.href).join(' ');

    // The strip scrolls sideways with its scrollbar hidden, so a tab past its
    // edge shows only what fits: a long label, a narrow window or the docked
    // chat panel can leave the active tab as a bare icon at the end. Keep the
    // active tab inside the visible part on every route change, when a tab
    // comes or goes, and whenever the strip or the active tab changes width
    // (the chat panel docking, a font that finishes loading). The row itself
    // shrinks to the strip, so its own width says nothing about the tabs.
    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) {
            return undefined;
        }
        revealActiveTab(strip);
        if (typeof ResizeObserver === 'undefined') {
            return undefined;
        }
        const observer = new ResizeObserver(() => {
            revealActiveTab(strip);
        });
        observer.observe(strip);
        const activeTab = strip.querySelector('[aria-current="page"]');
        if (activeTab) {
            observer.observe(activeTab);
        }
        return () => {
            observer.disconnect();
        };
    }, [activeHref, visibleTabsKey]);

    return (
        <nav className="border-b border-border dark:border-border-dark">
            <div ref={stripRef} className="-mb-px flex overflow-x-auto scrollbar-none">
                <div className="flex min-w-full @sm/main:min-w-0 gap-0.5 @sm/main:gap-1 @2xl/main:gap-2 @3xl/main:gap-3 px-1">
                    {tabs.map((tab) => (
                        <Link
                            key={tab.name}
                            href={tab.href}
                            title={tab.tooltip}
                            aria-current={currentPageMarker(tab.isActive)}
                            aria-label={tab.tooltip ? `${tab.name} — ${tab.tooltip}` : tab.name}
                            className={cn(
                                'flex items-center gap-1 @sm/main:gap-1.5 py-3 px-2 @2xl/main:px-2.5 border-b-2 font-medium text-sm whitespace-nowrap transition-colors',
                                tab.isActive
                                    ? 'border-primary dark:border-gray-100 dark:text-text-dark text-primary'
                                    : 'border-transparent text-text-secondary dark:text-text-secondary-dark/70 hover:text-text dark:hover:text-text-dark hover:border-border-hover dark:hover:border-border-hover-dark',
                            )}
                        >
                            {tab.icon}
                            {tab.name}
                        </Link>
                    ))}
                </div>
            </div>
        </nav>
    );
}
