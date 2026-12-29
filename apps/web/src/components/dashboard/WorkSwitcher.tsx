'use client';

import React, {
    useDeferredValue,
    useEffect,
    useMemo,
    useRef,
    useState,
    useTransition,
} from 'react';
import {
    Combobox,
    ComboboxButton,
    ComboboxInput,
    ComboboxOption,
    ComboboxOptions,
} from '@headlessui/react';
import {
    AlertTriangle,
    Building2,
    Check,
    ChevronDown,
    FolderOpen,
    LoaderCircle,
    Search,
    User,
    type LucideIcon,
} from 'lucide-react';
import { HoverPopup } from '@/components/works/detail/items/HoverPopup';
import { WorkErrorPopup } from '@/components/works/WorkErrorPopup';
import { onWorkGone } from '@/components/works/work-gone';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter as useTopLoaderRouter } from 'nextjs-toploader/app';
import { toast } from 'sonner';
import { getWorks, getWorkForStatusRefresh } from '@/app/actions/dashboard/works';
import { Work } from '@/lib/api/work';
import type { OrganizationResponse } from '@ever-works/contracts/api';
import { workKindHasRepository } from '@ever-works/contracts';
import { GenerateStatusType } from '@/lib/api/enums';
import { getPathname, usePathname } from '@/i18n/navigation';
import { directionOfText } from '@/lib/utils/bidi';
import { cn } from '@/lib/utils/cn';
import { getGenerationStatusConfig } from '@/lib/utils/generation-status';
import { getWorkIdFromPath, isWorkDetailPath, replaceWorkIdInPath } from '@/lib/utils/work-route';
import { openDocument } from '@/lib/leave-page';
import {
    buildWorkspaceHref,
    serializeWorkspaceScope,
    withoutWorkspacePrefix,
    type WorkspaceScope,
} from '@/lib/workspace-scope';
import { ShinyText } from '@/components/ui/ShinyText';
import { useDashboardCurrentWork } from '@/lib/hooks/use-dashboard-current-work';
import { useOrganizations } from '@/lib/hooks/use-organizations';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';

const WORK_SWITCHER_LIMIT = 1000;
/** A list older than this is read again when the menu opens. */
const LIST_STAYS_FRESH_MS = 60_000;
const PERSONAL_SCOPE: WorkspaceScope = { kind: 'personal' };

function organizationOfWork(
    work: Work,
    organizations: readonly OrganizationResponse[],
): OrganizationResponse | null {
    return organizations.find(({ id }) => id === work.organizationId) ?? null;
}

/** The workspace of a Work, when the person belongs to its Organization. */
function scopeOfWork(
    work: Work,
    organizations: readonly OrganizationResponse[],
): WorkspaceScope | null {
    const organization = organizationOfWork(work, organizations);
    if (!organization?.slug) {
        return null;
    }

    return { kind: 'organization', slug: organization.slug };
}

interface WorkspaceLabel {
    name: string;
    icon: LucideIcon;
}

/** `null` for an Organization the person does not belong to: its name is not known here. */
function workspaceLabelOfWork(
    work: Work,
    organizations: readonly OrganizationResponse[],
    personalName: string,
): WorkspaceLabel | null {
    if (!work.organizationId) {
        return { name: personalName, icon: User };
    }

    const organization = organizationOfWork(work, organizations);
    if (!organization) {
        return null;
    }

    return { name: organization.displayName ?? organization.slug, icon: Building2 };
}

function lieInSeveralWorkspaces(works: readonly Work[]): boolean {
    const workspaceIds = new Set(works.map((work) => work.organizationId ?? null));
    return workspaceIds.size > 1;
}

const matchesWorkQuery = (work: Work, query: string): boolean => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
        return true;
    }

    return (
        work.name.toLowerCase().includes(normalizedQuery) ||
        work.slug.toLowerCase().includes(normalizedQuery)
    );
};

function upsertWork(works: Work[], nextWork: Work): Work[] {
    const existingIndex = works.findIndex((work) => work.id === nextWork.id);
    if (existingIndex === -1) {
        return [nextWork, ...works];
    }

    return works.map((work) => (work.id === nextWork.id ? nextWork : work));
}

function mergeWorks(currentWorks: Work[], nextWorks: Work[]): Work[] {
    const workById = new Map(currentWorks.map((work) => [work.id, work]));

    for (const work of nextWorks) {
        workById.set(work.id, work);
    }

    return Array.from(workById.values());
}

/** What the person can open now, in the order of the list they know, with the Work that is open. */
function replaceWorks(currentWorks: Work[], freshWorks: Work[], openWorkId: string | null): Work[] {
    const freshIds = new Set(freshWorks.map((work) => work.id));

    return mergeWorks(currentWorks, freshWorks).filter(
        (work) => freshIds.has(work.id) || work.id === openWorkId,
    );
}

/** Lies in the menu, so it is mounted exactly while the menu is open. */
function MenuIsOpen({ onChange }: { onChange: (isOpen: boolean) => void }) {
    useEffect(() => {
        onChange(true);
        return () => onChange(false);
    }, [onChange]);

    return null;
}

export function WorkSwitcher() {
    const pathname = usePathname();
    const router = useTopLoaderRouter();
    const searchParams = useSearchParams();
    const locale = useLocale();
    const t = useTranslations('dashboard.works');
    const tStatus = useTranslations('dashboard.workDetail.status');
    const personalName = useTranslations('organizations.switcher')('personal');
    const [isNavigating, startNavigation] = useTransition();
    const [works, setWorks] = useState<Work[]>([]);
    const [query, setQuery] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [freshWorks, setFreshWorks] = useState<Work[] | null>(null);
    const hasLoadedRef = useRef(false);
    const loadedAtRef = useRef(0);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const routedWork = useDashboardCurrentWork();
    const deferredQuery = useDeferredValue(query);
    const currentScope = useWorkspaceScope() ?? PERSONAL_SCOPE;
    const { organizations } = useOrganizations();
    const appPath = withoutWorkspacePrefix(pathname);
    const isVisible = isWorkDetailPath(appPath);
    const currentWorkId = getWorkIdFromPath(appPath);

    const currentWork = useMemo(() => {
        const listedWork = works.find((work) => work.id === currentWorkId) ?? null;
        if (listedWork) {
            return listedWork;
        }

        return routedWork?.id === currentWorkId ? routedWork : null;
    }, [currentWorkId, works, routedWork]);

    const filteredWorks = useMemo(
        () => works.filter((work) => matchesWorkQuery(work, deferredQuery)),
        [deferredQuery, works],
    );
    const showsWorkspaces = useMemo(() => lieInSeveralWorkspaces(works), [works]);
    const currentWorkStatus = useMemo(() => {
        // A Project is never generated, so "not started" would stand beside its name for ever.
        if (!currentWork || !workKindHasRepository(currentWork.kind)) {
            return null;
        }

        const hasWarnings = !!currentWork.generateStatus?.warnings?.length;
        const statusStyle = getGenerationStatusConfig(currentWork.generateStatus?.status, {
            hasWarnings,
        });
        const isGenerating = statusStyle.labelKey === 'generating';
        const isGeneratedWithWarnings = statusStyle.labelKey === 'generatedWithWarnings';
        const label = isGeneratedWithWarnings
            ? tStatus('generated')
            : tStatus(statusStyle.labelKey);

        return {
            ...statusStyle,
            label,
            fullLabel: tStatus(statusStyle.labelKey),
            isGenerating,
            isGeneratedWithWarnings,
        };
    }, [currentWork, tStatus]);

    useEffect(() => {
        inputRef.current?.blur();
    }, [currentWorkId]);

    useEffect(() => {
        if (!routedWork || routedWork.id !== currentWorkId) {
            return;
        }

        setWorks((currentWorks) => upsertWork(currentWorks, routedWork));
    }, [currentWorkId, routedWork]);

    useEffect(() => {
        if (!isVisible || !currentWorkId || currentWork) {
            return;
        }

        let isCancelled = false;

        const loadCurrentWork = async () => {
            try {
                const refreshedWork = await getWorkForStatusRefresh(currentWorkId);
                if (isCancelled || !refreshedWork) {
                    return;
                }

                setWorks((currentWorks) => upsertWork(currentWorks, refreshedWork));
            } catch (error) {
                if (!isCancelled) {
                    console.error('Failed to load current Work for switcher:', error);
                }
            }
        };

        void loadCurrentWork();

        return () => {
            isCancelled = true;
        };
    }, [currentWork, currentWorkId, isVisible]);

    useEffect(() => {
        if (
            !isVisible ||
            !currentWorkId ||
            currentWork?.generateStatus?.status !== GenerateStatusType.GENERATING
        ) {
            return;
        }

        let isCancelled = false;
        let isRefreshing = false;

        const refreshCurrentWork = async () => {
            if (isRefreshing) {
                return;
            }

            isRefreshing = true;
            try {
                const refreshedWork = await getWorkForStatusRefresh(currentWorkId);
                if (isCancelled || !refreshedWork) {
                    return;
                }

                setWorks((currentWorks) => upsertWork(currentWorks, refreshedWork));
            } finally {
                isRefreshing = false;
            }
        };

        void refreshCurrentWork();
        const interval = window.setInterval(refreshCurrentWork, 5_000);

        return () => {
            isCancelled = true;
            window.clearInterval(interval);
        };
    }, [currentWork?.generateStatus?.status, currentWorkId, isVisible]);

    useEffect(() => {
        if (!isVisible || hasLoadedRef.current) {
            return;
        }

        let isCancelled = false;

        const loadWorks = async () => {
            setIsLoading(true);

            try {
                const response = await getWorks({ limit: WORK_SWITCHER_LIMIT });
                if (isCancelled) {
                    return;
                }

                if (!response.success) {
                    toast.error(response.error || t('searchFailed'));
                    return;
                }

                setWorks((currentWorks) => mergeWorks(currentWorks, response.works));
                hasLoadedRef.current = true;
                loadedAtRef.current = Date.now();
            } catch (error) {
                if (!isCancelled) {
                    console.error('Failed to load Works for switcher:', error);
                    toast.error(t('searchFailed'));
                }
            } finally {
                if (!isCancelled) {
                    setIsLoading(false);
                }
            }
        };

        loadWorks();

        return () => {
            isCancelled = true;
        };
    }, [isVisible, t]);

    useEffect(
        () =>
            onWorkGone((goneWorkId) => {
                setWorks((currentWorks) => currentWorks.filter((work) => work.id !== goneWorkId));
                loadedAtRef.current = 0;
            }),
        [],
    );

    useEffect(() => {
        const isFresh = Date.now() - loadedAtRef.current < LIST_STAYS_FRESH_MS;
        if (!isMenuOpen || isFresh) {
            return;
        }

        let isClosed = false;
        const readAgain = async () => {
            try {
                const response = await getWorks({ limit: WORK_SWITCHER_LIMIT });
                // A list asked for before the menu closed can still hold a Work left since then.
                if (isClosed) return;
                if (!response.success) {
                    toast.error(response.error || t('searchFailed'));
                    return;
                }

                hasLoadedRef.current = true;
                loadedAtRef.current = Date.now();
                setFreshWorks(response.works);
            } catch (error) {
                console.error('Failed to refresh Works for switcher:', error);
                if (!isClosed) toast.error(t('searchFailed'));
            }
        };

        void readAgain();
        return () => {
            isClosed = true;
        };
    }, [isMenuOpen, t]);

    // Somebody who searches keeps the results under the pointer until the search ends.
    const isSearching = isMenuOpen && query !== '';
    if (freshWorks && !isSearching) {
        setWorks(replaceWorks(works, freshWorks, currentWorkId));
        setFreshWorks(null);
    }

    if (!isVisible || !currentWorkId) {
        return null;
    }

    const handleWorkChange = (work: Work | null) => {
        if (!work || work.id === currentWorkId) {
            setQuery('');
            return;
        }

        const nextPathname = replaceWorkIdInPath(appPath, work.id);
        if (!nextPathname) {
            return;
        }

        const currentSearch = searchParams.toString();
        const nextUrl = currentSearch ? `${nextPathname}?${currentSearch}` : nextPathname;
        const nextScope = scopeOfWork(work, organizations) ?? currentScope;
        const localizedUrl = getPathname({
            href: buildWorkspaceHref(nextScope, nextUrl),
            locale,
        });
        const isAnotherWorkspace =
            serializeWorkspaceScope(nextScope) !== serializeWorkspaceScope(currentScope);

        setQuery('');
        inputRef.current?.blur();

        if (isAnotherWorkspace) {
            // Saves still waiting on this page belong to this workspace, so they finish first.
            startNavigation(async () => {
                await openDocument(localizedUrl);
            });
            return;
        }

        startNavigation(() => {
            router.replace(localizedUrl, { scroll: false });
        });
    };

    const shownText = query || currentWork?.name || '';

    return (
        <div className="min-w-0 flex-1 max-w-xs sm:max-w-sm lg:max-w-md">
            <Combobox value={currentWork} onChange={handleWorkChange} disabled={isLoading}>
                <div className="relative">
                    <div
                        className={cn(
                            'flex min-h-10 items-center gap-1.5 rounded-lg border px-2 py-2',
                            '@lg/main:gap-2 @lg/main:px-3',
                            'border-border dark:border-border-dark',
                            'bg-surface dark:bg-surface-dark',
                            'transition-colors',
                            'focus-within:border-primary dark:focus-within:border-primary-dark',
                            'focus-within:ring-2 focus-within:ring-primary/15',
                            (isLoading || isNavigating) && 'opacity-80',
                        )}
                    >
                        {isLoading || isNavigating ? (
                            <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-text-muted dark:text-text-muted-dark" />
                        ) : (
                            <Search className="h-4 w-4 shrink-0 text-text-muted dark:text-text-muted-dark" />
                        )}

                        <ComboboxInput
                            ref={inputRef}
                            dir={directionOfText(shownText)}
                            aria-label={t('search')}
                            className={cn(
                                'min-w-0 flex-1 truncate bg-transparent text-xs outline-none',
                                'text-text dark:text-text-dark',
                                'placeholder:text-text-muted dark:placeholder:text-text-muted-dark',
                            )}
                            displayValue={(work: Work | null) => work?.name ?? ''}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={t('search')}
                        />

                        {currentWorkStatus && (
                            <WorkStatusBadge
                                className="shrink-0"
                                label={currentWorkStatus.label}
                                badgeClassName={currentWorkStatus.badge}
                                isGenerating={currentWorkStatus.isGenerating}
                                showWarningIcon={currentWorkStatus.isGeneratedWithWarnings}
                                work={currentWork ?? undefined}
                                dot={{
                                    className: currentWorkStatus.dot,
                                    label: currentWorkStatus.fullLabel,
                                }}
                            />
                        )}

                        <ComboboxButton
                            className={cn(
                                '-mx-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md @lg/main:mx-0',
                                'text-text-muted dark:text-text-muted-dark',
                                'hover:bg-surface-hover dark:hover:bg-surface-hover-dark',
                            )}
                        >
                            <ChevronDown className="h-4 w-4" />
                        </ComboboxButton>
                    </div>

                    <ComboboxOptions
                        className={cn(
                            'absolute start-0 top-full z-50 mt-2 w-full overflow-hidden rounded-xl border shadow-xl',
                            'min-w-[min(18rem,calc(100vw-5rem))]',
                            'border-border dark:border-border-dark',
                            'bg-white dark:bg-surface-dark',
                            'max-h-80 p-1',
                            'empty:invisible',
                        )}
                    >
                        <MenuIsOpen onChange={setIsMenuOpen} />
                        <div className="max-h-78 overflow-y-auto">
                            {isLoading ? (
                                <div className="flex items-center gap-2 px-3 py-3 text-sm text-text-muted dark:text-text-muted-dark">
                                    <LoaderCircle className="h-4 w-4 animate-spin" />
                                    <span>{t('search')}</span>
                                </div>
                            ) : filteredWorks.length === 0 ? (
                                <div className="px-3 py-3 text-sm text-text-muted dark:text-text-muted-dark">
                                    {t('empty.notFound.withSearch')}
                                </div>
                            ) : (
                                filteredWorks.map((work) => {
                                    const isCurrentWork = work.id === currentWorkId;
                                    const workspace = showsWorkspaces
                                        ? workspaceLabelOfWork(work, organizations, personalName)
                                        : null;
                                    const hasWarnings = !!work.generateStatus?.warnings?.length;
                                    const statusStyle = getGenerationStatusConfig(
                                        work.generateStatus?.status,
                                        { hasWarnings },
                                    );
                                    const statusLabel = tStatus(statusStyle.labelKey);

                                    const isItemGenerating = statusStyle.labelKey === 'generating';
                                    const isItemGeneratedWithWarnings =
                                        statusStyle.labelKey === 'generatedWithWarnings';
                                    const displayLabel = isItemGeneratedWithWarnings
                                        ? tStatus('generated')
                                        : statusLabel;

                                    return (
                                        <ComboboxOption
                                            key={work.id}
                                            value={work}
                                            disabled={isCurrentWork || isNavigating}
                                            className={({ active, disabled }) =>
                                                cn(
                                                    'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm',
                                                    'text-text dark:text-text-dark',
                                                    active &&
                                                        'bg-surface-hover dark:bg-surface-hover-dark',
                                                    disabled && 'cursor-default opacity-60',
                                                )
                                            }
                                        >
                                            <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex min-w-0 items-center gap-2">
                                                        <FolderOpen className="h-4 w-4 shrink-0 text-text-muted dark:text-text-muted-dark" />
                                                        <span
                                                            dir="auto"
                                                            className="truncate font-medium"
                                                        >
                                                            {work.name}
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-wrap gap-x-2 ps-6 text-xs text-text-muted dark:text-text-muted-dark">
                                                        <div
                                                            dir="auto"
                                                            className="max-w-full truncate"
                                                        >
                                                            {work.slug}
                                                        </div>
                                                        {workspace && (
                                                            <div className="flex max-w-full min-w-0 items-center gap-1">
                                                                <workspace.icon className="h-3 w-3 shrink-0" />
                                                                <span
                                                                    dir="auto"
                                                                    className="truncate"
                                                                >
                                                                    {workspace.name}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="flex shrink-0 items-center gap-2 self-center">
                                                    {workKindHasRepository(work.kind) && (
                                                        <WorkStatusBadge
                                                            label={displayLabel}
                                                            badgeClassName={statusStyle.badge}
                                                            isGenerating={isItemGenerating}
                                                            showWarningIcon={
                                                                isItemGeneratedWithWarnings
                                                            }
                                                            work={work}
                                                        />
                                                    )}

                                                    {isCurrentWork && (
                                                        <Check className="h-4 w-4 shrink-0 text-primary dark:text-primary-dark" />
                                                    )}
                                                </div>
                                            </div>
                                        </ComboboxOption>
                                    );
                                })
                            )}
                        </div>
                    </ComboboxOptions>
                </div>
            </Combobox>
        </div>
    );
}

interface StatusDot {
    className: string;
    label: string;
}

/**
 * Below sm the header leaves the switcher about 100 px, too little for a pill in any language,
 * so the status shows as a dot there and as the pill from sm up.
 */
function DotOrPill({
    dot,
    isGenerating,
    pillClassName,
    children,
}: {
    dot: StatusDot;
    isGenerating: boolean;
    pillClassName: string;
    children: React.ReactNode;
}) {
    return (
        <>
            <span
                role="img"
                aria-label={dot.label}
                title={dot.label}
                className={cn(
                    'h-2 w-2 shrink-0 rounded-full sm:hidden',
                    dot.className,
                    isGenerating && 'animate-pulse',
                )}
            />
            <span className={cn(pillClassName, 'hidden sm:inline-flex')}>{children}</span>
        </>
    );
}

function statusTriggerClassName(
    pillClassName: string,
    className: string | undefined,
    hasDot: boolean,
): string {
    if (hasDot) {
        return cn('inline-flex shrink-0 items-center', className);
    }
    return pillClassName;
}

function WorkStatusBadge({
    label,
    badgeClassName,
    isGenerating,
    showWarningIcon,
    className,
    work,
    dot,
}: {
    label: string;
    badgeClassName: string;
    isGenerating: boolean;
    showWarningIcon: boolean;
    className?: string;
    /** When provided, shows an error/warning popup on hover */
    work?: Work;
    /** When provided, the status shows as this dot below sm */
    dot?: StatusDot;
}) {
    const errorMessage = work?.generateStatus?.error ?? work?.platformSyncLastErrorMessage ?? null;
    const warnings = work?.generateStatus?.warnings;
    const isWarn = showWarningIcon && !errorMessage;
    const hasPopup = !isGenerating && work && (!!errorMessage || !!warnings?.length);

    const badgeClassName_ = cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-normal whitespace-nowrap',
        badgeClassName,
        isGenerating && 'animate-pulse',
        className,
    );

    const badgeChildren = (
        <>
            {isGenerating ? <ShinyText text={label} /> : label}
            {showWarningIcon && <AlertTriangle className="h-3 w-3" />}
        </>
    );
    const content = dot ? (
        <DotOrPill dot={dot} isGenerating={isGenerating} pillClassName={badgeClassName_}>
            {badgeChildren}
        </DotOrPill>
    ) : (
        badgeChildren
    );
    const triggerClassName = statusTriggerClassName(badgeClassName_, className, Boolean(dot));

    if (!hasPopup || !work) {
        return <span className={triggerClassName}>{content}</span>;
    }

    return (
        <HoverPopup
            trigger={(ref, props) => (
                <span
                    ref={ref}
                    onMouseEnter={props.onMouseEnter}
                    onMouseLeave={props.onMouseLeave}
                    onClick={props.onClick}
                    onTouchEnd={props.onTouchEnd}
                    onKeyDown={props.onKeyDown}
                    aria-expanded={props['aria-expanded']}
                    aria-haspopup={props['aria-haspopup']}
                    className={triggerClassName}
                >
                    {content}
                </span>
            )}
        >
            <WorkErrorPopup
                workId={work.id}
                message={errorMessage}
                warnings={isWarn ? warnings : undefined}
                isWarn={isWarn}
                updatedAt={work.platformSyncLastErrorAt ?? work.updatedAt}
            />
        </HoverPopup>
    );
}
