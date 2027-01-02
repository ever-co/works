'use client';

import { useState, useRef, useCallback, useLayoutEffect, useEffect, useMemo } from 'react';
import {
    ItemData,
    Category,
    Collection,
    Tag,
    SourceValidationSettingsDto,
} from '@/lib/api/types-only';
import { ItemsList, type ItemsChange } from './ItemsList';
import { ItemsListSkeleton } from './ItemsListSkeleton';
import { AddItemModal } from './AddItemModal';
import { withAddedItem } from './added-item';
import { ItemsExportButton } from './ItemsExportButton';
import { ItemsImportButton } from './ItemsImportButton';
import { ItemsMoreMenu } from './ItemsMoreMenu';
import { useItemPicturesRun } from './use-item-pictures-run';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { useTranslations } from 'next-intl';
import { getWorkCapabilities } from '@ever-works/contracts';
import { Plus, Package, FolderTree, Tags as TagsIcon, Bookmark, ShieldCheck } from 'lucide-react';
import { getCategoryChoices, getCategoryName } from '@/lib/utils/items';
import { useWorkDetail, useWorkPermissions } from '../WorkDetailContext';
import { revealInStrip } from '../shared/reveal-in-strip';
import { CategoriesTab } from './CategoriesTab';
import { TagsTab } from './TagsTab';
import { CollectionsTab, type CollectionsChange } from './CollectionsTab';
import { SourceValidationSettingsCard } from './SourceValidationSettingsCard';
import { ItemsEmptyState } from './ItemsEmptyState';
import { ItemsLoadFailed } from './ItemsLoadFailed';
import { checkScreenshotAvailability, loadItemsForList } from '@/app/actions/dashboard/items';
import { ItemsProvider } from './ItemsContext';
import { itemsNameOf, useAddItemWords, useItemWords } from './item-words';
import { siteEntryOf } from './site-entry';
import type { ProviderOption } from '@/lib/api/types-only';

type TabType = 'items' | 'categories' | 'tags' | 'collections' | 'sourceHealth';

interface ItemsPageClientProps {
    workId: string;
    sourceValidationSettings?: SourceValidationSettingsDto | null;
}

export function ItemsPageClient({ workId, sourceValidationSettings }: ItemsPageClientProps) {
    const t = useTranslations('dashboard.workDetail.items');
    const permissions = useWorkPermissions();
    const { work } = useWorkDetail();
    const entry = siteEntryOf(work.kind);
    const hasPrice = getWorkCapabilities(work.kind).items.hasPrice === true;
    const itemsName = itemsNameOf(work.kind);
    const words = useItemWords(itemsName);
    const addWords = useAddItemWords(itemsName);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<TabType>('items');
    const [screenshotAvailable, setScreenshotAvailable] = useState(false);
    const [screenshotProviders, setScreenshotProviders] = useState<ProviderOption[]>([]);
    const [activeScreenshotProvider, setActiveScreenshotProvider] = useState<ProviderOption | null>(
        null,
    );
    const navRef = useRef<HTMLDivElement>(null);
    const [pillStyle, setPillStyle] = useState<{ left: number; width: number } | null>(null);

    // Items + taxonomy are loaded lazily on mount so the page shell
    // (title, tabs, search input, sticky actions) paints instantly
    // while the API clones the data repo in the background. The
    // result is keyed by `workId` so switching Works while a fetch
    // is in flight still shows skeletons (instead of the previous
    // Work's items) until the new fetch resolves — without needing
    // a setState-in-effect reset.
    type LoadedItems = {
        workId: string;
        items: ItemData[];
        categories: Category[];
        tags: Tag[];
        collections: Collection[];
        itemsFailed: boolean;
        taxonomyFailed: boolean;
        requestFailed: boolean;
    };
    const [loaded, setLoaded] = useState<LoadedItems | null>(null);
    const [attempt, setAttempt] = useState(0);

    const loadAgain = () => {
        setLoaded(null);
        setAttempt((previous) => previous + 1);
    };
    const picturesRun = useItemPicturesRun(workId, loadAgain);

    useEffect(() => {
        let cancelled = false;
        loadItemsForList(workId)
            .then((result) => {
                if (cancelled) return;
                setLoaded({ workId, ...result, requestFailed: false });
            })
            .catch((err) => {
                if (cancelled) return;
                // Security: log full error server-side only; never expose raw error
                // messages (which may contain DB hostnames, file paths, stack frames)
                // to the client UI.
                console.error('Failed to load items:', err);
                setLoaded({
                    workId,
                    items: [],
                    categories: [],
                    tags: [],
                    collections: [],
                    itemsFailed: true,
                    taxonomyFailed: true,
                    requestFailed: true,
                });
            });
        return () => {
            cancelled = true;
        };
    }, [workId, attempt]);

    const isLoadingItems = loaded?.workId !== workId;
    const items: ItemData[] | null = isLoadingItems ? null : loaded!.items;
    const initialCategories: Category[] = isLoadingItems ? [] : loaded!.categories;
    const initialTags: Tag[] = isLoadingItems ? [] : loaded!.tags;
    const initialCollections: Collection[] = isLoadingItems ? [] : loaded!.collections;
    // A Work that was never generated has nothing to load, with or without a Git account.
    const hasContent = Boolean(work.generateStatus) || Boolean(work.itemsCount);
    const canFail = !isLoadingItems && (hasContent || loaded!.requestFailed);
    const itemsFailed = canFail && loaded!.itemsFailed;
    const taxonomyFailed = canFail && loaded!.taxonomyFailed;
    const isTaxonomyTab =
        activeTab === 'categories' || activeTab === 'tags' || activeTab === 'collections';

    useLayoutEffect(() => {
        const nav = navRef.current;
        if (!nav) return;
        const activeBtn = nav.querySelector('[data-active="true"]') as HTMLElement | null;
        if (!activeBtn) return;
        setPillStyle({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
        if (nav.parentElement) revealInStrip(nav.parentElement, activeBtn);
    }, [activeTab]);

    useEffect(() => {
        if (permissions.canEdit) {
            checkScreenshotAvailability(workId).then((result) => {
                setScreenshotAvailable(result.available);
                setScreenshotProviders(result.providers ?? []);
                setActiveScreenshotProvider(result.activeProvider ?? null);
            });
        }
    }, [workId, permissions.canEdit]);

    const handleItemsChange = useCallback((change: ItemsChange) => {
        setLoaded((previous) => {
            if (!previous) {
                return previous;
            }
            return { ...previous, items: change(previous.items) };
        });
    }, []);

    // Ref to imperatively add items to the list
    const addItemRef = useRef<((item: ItemData) => void) | null>(null);

    // Get unique categories from existing items for the Add Item modal
    const categoryNames = Array.from(
        new Set(
            (items ?? [])
                .map((item) => getCategoryName(item.category))
                .filter((category): category is string => Boolean(category)),
        ),
    );

    // If no categories exist, provide some defaults
    const finalCategories = categoryNames.length > 0 ? categoryNames : [];

    // Callback to add item to the list immediately. Another tab, or a Work without items, has no list.
    const handleItemAdded = useCallback(
        (newItem: ItemData) => {
            if (addItemRef.current) {
                addItemRef.current(newItem);
                return;
            }
            handleItemsChange((previous) => withAddedItem(previous, newItem));
        },
        [handleItemsChange],
    );

    const handleCollectionsChange = useCallback((change: CollectionsChange) => {
        setLoaded((previous) => {
            if (!previous) {
                return previous;
            }
            return { ...previous, collections: change(previous.collections) };
        });
    }, []);

    const loadedItems = loaded?.items;
    const loadedCategories = loaded?.categories;
    const loadedCollections = loaded?.collections;
    const categoryChoices = useMemo(
        () => getCategoryChoices(loadedItems ?? [], loadedCategories ?? []),
        [loadedItems, loadedCategories],
    );

    const itemsContext = useMemo(
        () => ({
            workId,
            canEdit: permissions.canEdit,
            workWebsite: work.website,
            categoryChoices,
            collections: loadedCollections,
            screenshotAvailable,
            screenshotProviders,
            activeScreenshotProvider,
            hasPrice,
            itemsName,
        }),
        [
            activeScreenshotProvider,
            workId,
            permissions.canEdit,
            work.website,
            categoryChoices,
            loadedCollections,
            screenshotAvailable,
            screenshotProviders,
            hasPrice,
            itemsName,
        ],
    );

    const tabs = [
        { id: 'items' as const, label: words.listTab, icon: Package },
        { id: 'categories' as const, label: t('tabs.categories'), icon: FolderTree },
        { id: 'tags' as const, label: t('tabs.tags'), icon: TagsIcon },
        { id: 'collections' as const, label: t('tabs.collections'), icon: Bookmark },
        { id: 'sourceHealth' as const, label: t('tabs.sourceHealth'), icon: ShieldCheck },
    ];

    return (
        <ItemsProvider value={itemsContext}>
            <div className="mb-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-60">
                        <h2 className="text-2xl font-semibold text-text dark:text-text-dark">
                            {words.heading}
                        </h2>
                        <p className="text-text-secondary dark:text-text-secondary-dark mt-1">
                            {words.subtitle}
                        </p>
                    </div>
                    {activeTab === 'items' && (
                        <div className="flex flex-wrap items-center gap-2">
                            <ItemsExportButton workId={workId} />
                            {permissions.canEdit && <ItemsImportButton workId={workId} />}
                            {permissions.canEdit && (
                                <ItemsMoreMenu
                                    workId={workId}
                                    items={items ?? []}
                                    picturesRun={picturesRun}
                                />
                            )}
                            {permissions.canEdit && (
                                <Button
                                    variant="primary"
                                    onClick={() => setIsAddModalOpen(true)}
                                    className={cn(
                                        'inline-flex items-center gap-2 whitespace-nowrap',
                                        'text-sm',
                                    )}
                                >
                                    <Plus className="w-4 h-4" />
                                    {addWords.submit}
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Tabs Navigation */}
            <div className="inline-flex max-w-full items-center gap-1 mb-4 overflow-x-auto scrollbar-none rounded-lg border border-border dark:border-border-dark bg-muted/40 dark:bg-muted/10 p-1">
                <nav
                    ref={navRef}
                    className="relative flex gap-1"
                    aria-label={t('tabs.navigationLabel')}
                >
                    {/* Sliding pill background */}
                    {pillStyle && (
                        <div
                            className="absolute top-0 bottom-0 rounded-md bg-button-primary dark:bg-button-primary-dark shadow-sm pointer-events-none transition-all duration-200 ease-in-out"
                            style={{ left: pillStyle.left, width: pillStyle.width }}
                        />
                    )}
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        const isActive = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                data-active={isActive}
                                onClick={() => setActiveTab(tab.id)}
                                className={cn(
                                    'relative z-10 cursor-pointer flex flex-1 items-center justify-center text-xs gap-2 whitespace-nowrap rounded-md px-4 py-1.5 font-medium transition-colors duration-200',
                                    isActive
                                        ? 'text-white dark:text-button-primary-foreground-dark'
                                        : 'text-text-secondary dark:text-text-secondary-dark hover:text-text dark:hover:text-text-dark',
                                )}
                            >
                                <Icon className="w-4 h-4" />
                                {tab.label}
                            </button>
                        );
                    })}
                </nav>
            </div>

            {/* Tab Content */}
            {activeTab === 'items' && isLoadingItems && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                            {t('loadingFromRepo')}
                        </p>
                    </div>
                    <ItemsListSkeleton />
                </div>
            )}
            {activeTab === 'items' &&
                !isLoadingItems &&
                !itemsFailed &&
                (items!.length === 0 ? (
                    <ItemsEmptyState workId={workId} />
                ) : (
                    <ItemsList
                        items={items!}
                        onItemsChange={handleItemsChange}
                        addItemRef={addItemRef}
                    />
                ))}

            {activeTab === 'items' && itemsFailed && <ItemsLoadFailed onRetry={loadAgain} />}
            {isTaxonomyTab && taxonomyFailed && <ItemsLoadFailed onRetry={loadAgain} />}

            {/*
             * `key={loaded?.workId ?? 'pending'}` forces a remount of
             * each taxonomy tab when items finish loading. Without
             * this, `CategoriesTab` / `TagsTab` / `CollectionsTab`
             * each call `useState(initialX)` and snapshot the empty
             * array on first render — they would never observe the
             * real taxonomy when it arrives, leaving the tab stuck
             * blank until the user navigated away and back.
             */}
            {activeTab === 'categories' && !taxonomyFailed && (
                <CategoriesTab
                    key={loaded?.workId ?? 'pending'}
                    workId={workId}
                    initialCategories={initialCategories}
                    items={items ?? []}
                    canEdit={permissions.canEdit}
                />
            )}

            {activeTab === 'tags' && !taxonomyFailed && (
                <TagsTab
                    key={loaded?.workId ?? 'pending'}
                    workId={workId}
                    initialTags={initialTags}
                    items={items ?? []}
                    canEdit={permissions.canEdit}
                />
            )}

            {activeTab === 'collections' && !taxonomyFailed && (
                <CollectionsTab
                    key={loaded?.workId ?? 'pending'}
                    workId={workId}
                    initialCollections={initialCollections}
                    onCollectionsChange={handleCollectionsChange}
                    items={items ?? []}
                    canEdit={permissions.canEdit}
                />
            )}

            {activeTab === 'sourceHealth' && (
                <SourceValidationSettingsCard
                    workId={workId}
                    settings={
                        sourceValidationSettings ?? {
                            enabled: false,
                            cadence: null,
                            nextRunAt: null,
                            lastRunAt: null,
                            allowedCadences: [],
                        }
                    }
                />
            )}

            {permissions.canEdit && (
                <AddItemModal
                    workId={workId}
                    entry={entry}
                    categories={finalCategories}
                    isOpen={isAddModalOpen}
                    onClose={() => setIsAddModalOpen(false)}
                    onItemAdded={handleItemAdded}
                />
            )}
        </ItemsProvider>
    );
}
