'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import type { WorkKind } from '@ever-works/contracts';
import { Work } from '@/lib/api/work';
import { WorkList } from '@/components/works/WorkList';
import { WorksKanbanView } from '@/components/works/WorksKanbanView';
import { WorksCreateComposer } from '@/components/works/WorksCreateComposer';
import { WorkKindFilter } from '@/components/works/WorkKindFilter';
import { ViewModeSwitch, type ViewMode } from '@/components/works/ViewModeSwitch';
import { EmptyState } from '@/components/common/EmptyState';
import { ListLoadFailed, NOT_KNOWN } from '@/components/common/ListLoadFailed';
import { ROUTES } from '@/lib/constants';
import { useRouter } from '@/i18n/navigation';
import { getWorks } from '@/app/actions/dashboard/works';
import { getWorkStats } from '@/app/actions/dashboard/works';
import { cn } from '@/lib/utils/cn';
import {
    WORK_KIND_FILTER_PARAM,
    readWorkKindFilter,
    withWorkKindFilter,
    workKindFilterChoices,
} from '@/lib/work-kinds/kind-filter';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { FolderKanban } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';

const MIN_SEARCH_CHARS = 3;
const DEBOUNCE_MS = 300;
const KANBAN_LIMIT = 500;

interface WorkStats {
    totalWorks: number;
    totalItems: number;
    generatingCount: number;
}

interface WorksClientProps {
    initialWorks: Work[];
    totalWorks: number;
    /** True when `initialWorks` is empty because it could not be read. */
    initialLoadFailed?: boolean;
    /** `null` when they could not be read. */
    initialStats: WorkStats | null;
    /** Work kinds whose flag resolved to disabled (APW-01 T23 — hides the App chip). */
    disabledKinds?: string[];
    /** The type `initialWorks` was read for; `null` when it holds every type. */
    initialKind?: WorkKind | null;
    /** Whether this installation creates Projects; only then the filter offers them. */
    projectWorksEnabled?: boolean;
    /** Set while the list shows the Works of one Organization only. */
    organizationId?: string;
}

const NO_KINDS: readonly string[] = [];

export default function WorksClient({
    initialWorks,
    totalWorks,
    initialLoadFailed = false,
    initialStats,
    disabledKinds,
    initialKind = null,
    projectWorksEnabled = false,
    organizationId,
}: WorksClientProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const t = useTranslations('dashboard.works');
    const tKind = useTranslations('dashboard.workKind');
    const locale = useLocale();
    const [works, setWorks] = useState<Work[]>(initialWorks);
    const [total, setTotal] = useState(totalWorks);
    const [loadFailed, setLoadFailed] = useState(initialLoadFailed);
    const [loading, setLoading] = useState(false);
    const initialQuery = searchParams.get('q') ?? '';
    const [searchQuery, setSearchQuery] = useState(initialQuery);
    const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
    const [page, setPage] = useState(1);
    const [stats, setStats] = useState(initialStats);
    const [kanbanWorks, setKanbanWorks] = useState<Work[]>([]);
    const [kanbanLoading, setKanbanLoading] = useState(false);
    const [kanbanFailed, setKanbanFailed] = useState(false);
    const kanbanRequestIdRef = useRef(0);
    const itemsPerPage = 20;
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [viewMode, setViewMode] = useState<ViewMode>(() => {
        if (typeof window === 'undefined') return 'card';
        return (localStorage.getItem('works-view-mode') as ViewMode) || 'card';
    });

    const handleViewModeChange = (mode: ViewMode) => {
        setViewMode(mode);
        localStorage.setItem('works-view-mode', mode);
    };

    // Handle query params: ?focus=search or ?q=searchterm
    useEffect(() => {
        const q = searchParams.get('q');
        if (q) {
            setSearchQuery(q);
            setDebouncedQuery(q);
            searchInputRef.current?.focus();
            const url = new URL(window.location.href);
            url.searchParams.delete('q');
            window.history.replaceState({}, '', url.toString());
        } else if (searchParams.get('focus') === 'search' && searchInputRef.current) {
            searchInputRef.current.focus();
            const url = new URL(window.location.href);
            url.searchParams.delete('focus');
            window.history.replaceState({}, '', url.toString());
        }
    }, [searchParams]);

    // Request tracking to ignore stale responses
    const requestIdRef = useRef(0);
    const kind = readWorkKindFilter(searchParams.get(WORK_KIND_FILTER_PARAM));
    // What the list on screen was read for: `initialWorks` answers the first search.
    const listed = useRef({ query: '', kind: initialKind });

    const performSearch = useCallback(
        async (query: string, currentPage: number) => {
            // Increment request ID to track this specific request
            const currentRequestId = ++requestIdRef.current;

            listed.current = { query, kind };
            setLoading(true);
            try {
                const response = await getWorks({
                    search: query || undefined,
                    kind: kind ?? undefined,
                    limit: itemsPerPage,
                    offset: (currentPage - 1) * itemsPerPage,
                    organizationId,
                });

                // Only update state if this is still the latest request
                if (currentRequestId !== requestIdRef.current) return;

                setLoadFailed(!response.success);
                if (response.success) {
                    setWorks(response.works);
                    setTotal(response.total);
                }
            } catch (error) {
                // Only show error if this is still the latest request
                if (currentRequestId === requestIdRef.current) {
                    console.error('Failed to search works:', error);
                    setLoadFailed(true);
                    toast.error(t('searchFailed'));
                }
            } finally {
                // Only clear loading if this is still the latest request
                if (currentRequestId === requestIdRef.current) {
                    setLoading(false);
                }
            }
        },
        [itemsPerPage, kind, organizationId, t],
    );

    const refreshStats = useCallback(async () => {
        try {
            const response = await getWorkStats();
            if (response.success) {
                setStats({
                    totalWorks: response.totalWorks,
                    totalItems: response.totalItems,
                    generatingCount: response.generatingCount,
                });
            }
        } catch (error) {
            console.error('Failed to refresh Work stats:', error);
        }
    }, []);

    const fetchKanbanWorks = useCallback(
        async (query: string) => {
            const currentRequestId = ++kanbanRequestIdRef.current;
            setKanbanLoading(true);
            try {
                const response = await getWorks({
                    search: query || undefined,
                    kind: kind ?? undefined,
                    limit: KANBAN_LIMIT,
                    offset: 0,
                    organizationId,
                });
                if (currentRequestId !== kanbanRequestIdRef.current) return;

                setKanbanFailed(!response.success);
                if (response.success) {
                    setKanbanWorks(response.works);
                }
            } catch (error) {
                if (currentRequestId === kanbanRequestIdRef.current) {
                    console.error('Failed to fetch kanban works:', error);
                    setKanbanFailed(true);
                    toast.error(t('searchFailed'));
                }
            } finally {
                if (currentRequestId === kanbanRequestIdRef.current) {
                    setKanbanLoading(false);
                }
            }
        },
        [kind, organizationId, t],
    );

    // Debounce search query
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedQuery(searchQuery);
        }, DEBOUNCE_MS);

        return () => clearTimeout(timer);
    }, [searchQuery]);

    // Perform search when the debounced query or the type changes
    useEffect(() => {
        const isNewKind = listed.current.kind !== kind;
        const isNewQuery = listed.current.query !== debouncedQuery;
        // Search when query is empty (to reset) or has MIN_SEARCH_CHARS+ characters
        const isSearchable = debouncedQuery === '' || debouncedQuery.length >= MIN_SEARCH_CHARS;
        const isSearchNeeded = isNewKind || (isNewQuery && isSearchable);
        if (!isSearchNeeded) return;

        setPage(1); // Reset to first page on new search
        performSearch(debouncedQuery, 1);
    }, [debouncedQuery, kind, performSearch]);

    useEffect(() => {
        if (viewMode === 'kanban') {
            void fetchKanbanWorks(debouncedQuery);
        }
    }, [viewMode, debouncedQuery, fetchKanbanWorks]);

    const handlePageChange = async (newPage: number) => {
        setPage(newPage);
        performSearch(debouncedQuery, newPage);
    };

    // The address holds the type, so a reload, a bookmark and "back" show the same list.
    const showKind = (next: WorkKind | null) => {
        const address = withWorkKindFilter(window.location.href, next);
        window.history.replaceState({}, '', address);
    };

    const kindChoices = useMemo(
        () =>
            workKindFilterChoices({
                disabledKinds: disabledKinds ?? NO_KINDS,
                projectWorksEnabled,
                selected: kind,
            }),
        [disabledKinds, projectWorksEnabled, kind],
    );

    const isKanban = viewMode === 'kanban';

    const loadAgain = () => {
        void performSearch(debouncedQuery, page);
        if (isKanban) void fetchKanbanWorks(debouncedQuery);
        if (!stats) void refreshStats();
    };

    const generatingCount = stats?.generatingCount ?? 0;

    useEffect(() => {
        const interval = setInterval(
            () => {
                if (!document.hidden) {
                    void refreshStats();
                }
            },
            generatingCount > 0 ? 3000 : 30000,
        );

        return () => clearInterval(interval);
    }, [refreshStats, generatingCount]);

    const totalPages = Math.ceil(total / itemsPerPage);
    const hasWorks = works.length > 0;
    const showsLoadFailed = loadFailed || (isKanban && hasWorks && kanbanFailed);
    const isEmpty = !loading && !hasWorks && !loadFailed;
    const showsNoWorks = isEmpty && kind === null;
    let noneOfKindText: 'kindFilter.empty' | 'kindFilter.emptySearch' = 'kindFilter.empty';
    if (searchQuery) noneOfKindText = 'kindFilter.emptySearch';
    const isBoardUnknown = kanbanFailed && kanbanWorks.length === 0;
    const summaryCards = [
        {
            label: t('summary.totalWorks'),
            value: stats?.totalWorks,
            accent: 'text-blue-600 dark:text-blue-300',
            active: false,
        },
        {
            label: t('summary.generating'),
            value: stats?.generatingCount,
            accent: 'text-primary',
            active: generatingCount > 0,
        },
        {
            label: t('summary.totalItems'),
            value: stats?.totalItems,
            accent: 'text-emerald-600 dark:text-emerald-300',
            active: false,
        },
    ];

    return (
        <div className="w-full">
            <PageHeader
                icon={FolderKanban}
                title={t('title')}
                subtitle={t('subtitle')}
                tone="work"
                actions={
                    <div className="flex flex-wrap gap-2">
                        {summaryCards.map((card) => (
                            <div
                                key={card.label}
                                className={cn(
                                    'rounded-lg border px-3 py-2 bg-card dark:bg-card-primary-dark text-start min-w-[120px]',
                                    'border-border dark:border-border-dark transition-colors',
                                    card.active &&
                                        'border-primary/40 shadow-[0_0_0_1px_rgba(59,130,246,0.08)]',
                                )}
                            >
                                <p className="text-[11px] uppercase tracking-wide text-text-muted dark:text-text-muted-dark">
                                    {card.label}
                                </p>
                                <p
                                    className={cn(
                                        'mt-1 text-lg font-semibold',
                                        card.accent,
                                        card.active && 'animate-pulse',
                                    )}
                                >
                                    {card.value?.toLocaleString(locale) ?? NOT_KNOWN}
                                </p>
                            </div>
                        ))}
                    </div>
                }
            />

            {/* Dashboard polish (2026-05-27) — top-of-page composer
                with Work chips + Manual/Import buttons. Replaces the
                old "+ New Work" button next to the search input: the
                composer is the entry point and the two buttons cover
                the manual/import flows that previously lived behind
                that single CTA. Same shape as `/missions` and
                `/ideas`. */}
            <WorksCreateComposer
                {...(disabledKinds ? { disabledKinds } : {})}
                projectWorksEnabled={projectWorksEnabled}
            />

            {/* Search bar + type filter */}
            <div className="mb-8 flex flex-col gap-2 @lg/main:flex-row @lg/main:items-center">
                <div className="relative flex-1">
                    <input
                        ref={searchInputRef}
                        type="text"
                        placeholder={t('search')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className={cn(
                            'w-full px-4 py-2 ps-10 rounded-lg',
                            'bg-surface dark:bg-surface-dark',
                            'border border-border dark:border-border-dark',
                            'text-text dark:text-text-dark',
                            'placeholder:text-text-muted dark:placeholder:text-text-muted-dark',
                            'focus:outline-none focus:ring-2 focus:ring-primary',
                        )}
                    />
                    <svg
                        className="absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted dark:text-text-muted-dark"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                    </svg>
                </div>
                <WorkKindFilter
                    value={kind}
                    kinds={kindChoices}
                    onChange={showKind}
                    className="w-full @lg/main:w-52"
                />
            </div>

            {/* Work Count + View Mode Switch */}
            {total > 0 && (
                <div className="mb-4 flex items-center justify-between gap-2">
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('showing', { current: works.length, total })}
                    </p>
                    <ViewModeSwitch
                        mode={viewMode}
                        onChange={handleViewModeChange}
                        cardLabel={t('viewMode.card')}
                        kanbanLabel={t('viewMode.kanban')}
                    />
                </div>
            )}

            {/* Works List / Kanban */}
            {showsLoadFailed && !loading && (
                <ListLoadFailed list="works" onRetry={loadAgain} className="mb-6" />
            )}
            {loading ? (
                <div className="flex justify-center py-12">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                </div>
            ) : hasWorks ? (
                <>
                    {viewMode === 'kanban' ? (
                        kanbanLoading ? (
                            <div className="flex justify-center py-12">
                                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                            </div>
                        ) : (
                            !isBoardUnknown && <WorksKanbanView works={kanbanWorks} />
                        )
                    ) : (
                        <WorkList
                            initialWorks={works}
                            onUpdate={(updatedWorks) => setWorks(updatedWorks)}
                        />
                    )}

                    {/* Pagination — hidden in kanban mode */}
                    {viewMode !== 'kanban' && totalPages > 1 && (
                        <div className="mt-8 flex justify-center">
                            <nav className="flex gap-2">
                                <button
                                    onClick={() => handlePageChange(page - 1)}
                                    disabled={page === 1}
                                    className={cn(
                                        'px-4 py-2 rounded-lg transition-colors',
                                        'border border-border dark:border-border-dark',
                                        page === 1
                                            ? 'text-text-muted dark:text-text-muted-dark cursor-not-allowed'
                                            : 'text-text dark:text-text-dark hover:bg-surface dark:hover:bg-surface-dark',
                                    )}
                                >
                                    {t('pagination.previous')}
                                </button>

                                {/* Page Numbers */}
                                <div className="flex gap-1">
                                    {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                                        let pageNum;
                                        if (totalPages <= 5) {
                                            pageNum = i + 1;
                                        } else if (page <= 3) {
                                            pageNum = i + 1;
                                        } else if (page >= totalPages - 2) {
                                            pageNum = totalPages - 4 + i;
                                        } else {
                                            pageNum = page - 2 + i;
                                        }

                                        return (
                                            <button
                                                key={pageNum}
                                                onClick={() => handlePageChange(pageNum)}
                                                className={cn(
                                                    'px-3 py-2 rounded-lg transition-colors',
                                                    pageNum === page
                                                        ? 'bg-primary text-white'
                                                        : 'text-text dark:text-text-dark hover:bg-surface dark:hover:bg-surface-dark',
                                                )}
                                            >
                                                {pageNum}
                                            </button>
                                        );
                                    })}
                                </div>

                                <button
                                    onClick={() => handlePageChange(page + 1)}
                                    disabled={page === totalPages}
                                    className={cn(
                                        'px-4 py-2 rounded-lg transition-colors',
                                        'border border-border dark:border-border-dark',
                                        page === totalPages
                                            ? 'text-text-muted dark:text-text-muted-dark cursor-not-allowed'
                                            : 'text-text dark:text-text-dark hover:bg-surface dark:hover:bg-surface-dark',
                                    )}
                                >
                                    {t('pagination.next')}
                                </button>
                            </nav>
                        </div>
                    )}
                </>
            ) : (
                showsNoWorks && (
                    <EmptyState
                        title={t('empty.notFound.title')}
                        description={
                            searchQuery
                                ? t('empty.notFound.withSearch')
                                : t('empty.notFound.withoutSearch')
                        }
                        action={{
                            label: t('empty.action'),
                            onClick: () => {
                                router.push(ROUTES.DASHBOARD_NEW);
                            },
                        }}
                        helpTarget={searchQuery ? undefined : 'creating-a-work'}
                    />
                )
            )}
            {isEmpty && kind && (
                <EmptyState
                    title={t('empty.notFound.title')}
                    description={t(noneOfKindText, { kind: tKind(kind) })}
                    action={{
                        label: t('kindFilter.showAll'),
                        onClick: () => showKind(null),
                    }}
                />
            )}
        </div>
    );
}
