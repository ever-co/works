'use client';

import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ItemData } from '@/lib/api/types-only';
import { cn } from '@/lib/utils/cn';
import { withAddedItem } from './added-item';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { useTranslations } from 'next-intl';
import { Grid as GridIcon, List as ListIcon, ListChecks } from 'lucide-react';
import { BulkItemsBar } from './BulkItemsBar';
import { ItemCard, type ItemPicking } from './ItemCard';
import { useItemWords } from './item-words';
import { useItemsContext } from './ItemsContext';
import { useItemSelection, type ItemSelection } from './use-item-selection';
import { getCategoryName, getCategoryNames } from '@/lib/utils/items';

export type ItemsChange = (items: ItemData[]) => ItemData[];

interface ItemsListProps {
    items: ItemData[];
    /**
     * The same change for the list the page keeps: this one is gone while another tab is open, and
     * the other tabs count the items of theirs.
     */
    onItemsChange?: (change: ItemsChange) => void;
    /** Ref to imperatively add a new item to the list */
    addItemRef?: React.RefObject<((item: ItemData) => void) | null>;
}

// Heights of rows that are not drawn yet. A drawn row counts with its own height.
const GRID_ROW_HEIGHT = 200; // Approximate height for grid cards
const LIST_ITEM_HEIGHT = 80; // Approximate height for list items
const GAP = 16; // Gap between items (gap-4 = 16px)

// Hook to get responsive column count based on main content container width
function useColumnCount(viewMode: 'grid' | 'list') {
    const [columns, setColumns] = useState(3);

    useEffect(() => {
        if (viewMode === 'list') return;

        const container = document.getElementById('main-content');
        if (!container) return;

        const updateColumns = () => {
            const width = container.clientWidth;
            if (width >= 768) {
                setColumns(3);
            } else if (width >= 480) {
                setColumns(2);
            } else {
                setColumns(1);
            }
        };

        const observer = new ResizeObserver(updateColumns);
        observer.observe(container);
        updateColumns();

        return () => observer.disconnect();
    }, [viewMode]);

    return viewMode === 'list' ? 1 : columns;
}

export function ItemsList({ items: initialItems, onItemsChange, addItemRef }: ItemsListProps) {
    const t = useTranslations('dashboard.workDetail.items');
    const [items, setItems] = useState(() => sortItems(initialItems));
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
    const [scrollContainer, setScrollContainer] = useState<HTMLElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const columns = useColumnCount(viewMode);
    const { canEdit, itemsName = 'items' } = useItemsContext();
    const words = useItemWords(itemsName);
    const selection = useItemSelection();
    const clearSelection = selection.clear;

    // Read ?q= from URL for AI-driven search
    const initialQuery =
        typeof window !== 'undefined'
            ? (new URLSearchParams(window.location.search).get('q') ?? '')
            : '';
    const [searchQuery, setSearchQuery] = useState(initialQuery);

    // State, because the virtualizer draws its first rows only on the render after it gets this element.
    useEffect(() => {
        setScrollContainer(document.getElementById('main-content'));
    }, []);

    // Handle ?q= param on mount
    useEffect(() => {
        if (initialQuery) {
            searchInputRef.current?.focus();
            const url = new URL(window.location.href);
            url.searchParams.delete('q');
            window.history.replaceState({}, '', url.toString());
        }
    }, [initialQuery]);

    const changeItems = useCallback(
        (change: ItemsChange) => {
            setItems(change);
            onItemsChange?.(change);
        },
        [onItemsChange],
    );

    // Expose addItem function via ref for parent components
    const handleAddItem = useCallback(
        (newItem: ItemData) => {
            changeItems((prev) => sortItems(withAddedItem(prev, newItem)));
        },
        [changeItems],
    );

    // Assign the addItem handler to the ref
    useEffect(() => {
        if (!addItemRef) {
            return;
        }
        addItemRef.current = handleAddItem;
        return () => {
            addItemRef.current = null;
        };
    }, [addItemRef, handleAddItem]);

    // Memoize categories to prevent recalculation
    const categories = useMemo(() => {
        const names = items
            .map((item) => getCategoryName(item.category))
            .filter((category): category is string => Boolean(category));
        return Array.from(new Set(names));
    }, [items]);

    // Memoize filtered items to prevent unnecessary recalculations
    const filteredItems = useMemo(() => {
        const query = searchQuery.toLowerCase();
        return items.filter((item) => {
            const matchesSearch =
                query === '' ||
                item.name.toLowerCase().includes(query) ||
                item.description?.toLowerCase().includes(query);

            const matchesCategory =
                !selectedCategory || getCategoryNames(item.category).includes(selectedCategory);

            return matchesSearch && matchesCategory;
        });
    }, [items, searchQuery, selectedCategory]);

    // What is picked is always what the list shows
    const handleSearch = (query: string) => {
        setSearchQuery(query);
        clearSelection();
    };

    const handleCategory = (category: string | null) => {
        setSelectedCategory(category);
        clearSelection();
    };

    const handleItemsDelete = useCallback(
        (slugs: readonly string[]) => {
            const deleted = new Set(slugs);
            changeItems((prev) => prev.filter((item) => !deleted.has(item.slug ?? '')));
        },
        [changeItems],
    );

    const handleItemsFeature = useCallback(
        (slugs: readonly string[], featured: boolean) => {
            const changed = new Set(slugs);
            changeItems((prev) => {
                const next = prev.map((item) => {
                    const isChanged = changed.has(item.slug ?? '');
                    return isChanged ? { ...item, featured } : item;
                });
                return sortItems(next);
            });
        },
        [changeItems],
    );

    // Memoized callback for item deletion
    const handleItemDelete = useCallback(
        (itemSlug: string) => {
            changeItems((prev) => prev.filter((i) => i.slug !== itemSlug));
        },
        [changeItems],
    );

    const handleItemUpdate = useCallback(
        (updated: Partial<ItemData> & { slug?: string }) => {
            if (!updated.slug) return;
            changeItems((prev) =>
                sortItems(
                    prev.map((item) =>
                        item.slug === updated.slug ? { ...item, ...updated } : item,
                    ),
                ),
            );
        },
        [changeItems],
    );

    return (
        <div className="space-y-6">
            {/* Search and Filter Bar */}
            <div className="flex flex-col @sm/main:flex-row @sm/main:items-center gap-4">
                <div className="flex-1">
                    <Input
                        type="text"
                        placeholder={words.search}
                        value={searchQuery}
                        onChange={(e) => handleSearch(e.target.value)}
                        variant="form"
                        className="w-full"
                    />
                </div>

                <div className="flex gap-2 items-center border p-[3px] rounded-xl">
                    <Select
                        value={selectedCategory || '__all__'}
                        onValueChange={(val) => handleCategory(val === '__all__' ? null : val)}
                        size="sm"
                        className="w-auto min-w-36"
                    >
                        <option value="__all__">{t('allCategories')}</option>
                        {categories.map((cat) => (
                            <option key={cat} value={cat}>
                                {UnSlug(cat)}
                            </option>
                        ))}
                    </Select>

                    <div className="flex items-center rounded-lg border border-border dark:border-border-dark">
                        <Button
                            variant={viewMode === 'grid' ? 'primary' : 'ghost'}
                            size="sm"
                            onClick={() => setViewMode('grid')}
                            className="rounded-e-none"
                        >
                            <GridIcon className="w-3 h-3" />
                        </Button>
                        <Button
                            variant={viewMode === 'list' ? 'primary' : 'ghost'}
                            size="sm"
                            onClick={() => setViewMode('list')}
                            className="rounded-s-none"
                        >
                            <ListIcon className="w-4 h-4" />
                        </Button>
                    </div>
                </div>
            </div>

            {/* Items Count */}
            <div className="flex items-center justify-between">
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                    {words.showing({ current: filteredItems.length, total: items.length })}
                </p>
                {canEdit && !selection.isSelecting && (
                    <Button variant="ghost" size="sm" onClick={selection.start}>
                        <ListChecks className="w-4 h-4" />
                        {t('selectSeveral.start')}
                    </Button>
                )}
            </div>

            {canEdit && selection.isSelecting && (
                <BulkItemsBar
                    items={items}
                    shownItems={filteredItems}
                    selection={selection}
                    onDeleted={handleItemsDelete}
                    onFeatured={handleItemsFeature}
                />
            )}

            {/* Items Display */}
            {filteredItems.length === 0 ? (
                <div className="text-center py-12">
                    <p className="text-text-secondary dark:text-text-secondary-dark">
                        {words.noMatch}
                    </p>
                </div>
            ) : (
                <VirtualizedItemsList
                    // The virtualizer keeps the row heights it knows until the number of rows changes
                    key={viewMode}
                    items={filteredItems}
                    viewMode={viewMode}
                    columns={columns}
                    onItemDelete={handleItemDelete}
                    onItemUpdate={handleItemUpdate}
                    selection={selection}
                    scrollContainer={scrollContainer}
                />
            )}
        </div>
    );
}

// Memoized ItemCard to prevent unnecessary re-renders
const MemoizedItemCard = React.memo(ItemCard);

interface VirtualizedItemsListProps {
    items: ItemData[];
    viewMode: 'grid' | 'list';
    columns: number;
    onItemDelete: (itemSlug: string) => void;
    onItemUpdate: (item: Partial<ItemData> & { slug?: string }) => void;
    selection: ItemSelection;
    scrollContainer: HTMLElement | null;
}

function pickingOf(selection: ItemSelection, slug: string | undefined): ItemPicking | undefined {
    if (!selection.isSelecting || !slug) {
        return undefined;
    }
    return { isPicked: selection.slugs.has(slug), onToggle: () => selection.toggle(slug) };
}

function VirtualizedItemsList({
    items,
    viewMode,
    columns,
    onItemDelete,
    onItemUpdate,
    selection,
    scrollContainer,
}: VirtualizedItemsListProps) {
    const listRef = useRef<HTMLDivElement>(null);
    const [scrollMargin, setScrollMargin] = useState(0);

    // Calculate scroll margin (offset from top of scroll container to this component)
    useEffect(() => {
        const calculateScrollMargin = () => {
            if (listRef.current && scrollContainer) {
                const listRect = listRef.current.getBoundingClientRect();
                const containerRect = scrollContainer.getBoundingClientRect();
                setScrollMargin(listRect.top - containerRect.top + scrollContainer.scrollTop);
            }
        };

        calculateScrollMargin();
        // Recalculate on resize
        window.addEventListener('resize', calculateScrollMargin);
        return () => window.removeEventListener('resize', calculateScrollMargin);
    }, [scrollContainer]);

    // Calculate rows for grid view
    const rows = useMemo(() => {
        if (viewMode === 'list') {
            return items.map((item) => [item]);
        }
        // Group items into rows based on column count
        const result: ItemData[][] = [];
        for (let i = 0; i < items.length; i += columns) {
            result.push(items.slice(i, i + columns));
        }
        return result;
    }, [items, columns, viewMode]);

    const rowVirtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scrollContainer,
        estimateSize: () => (viewMode === 'list' ? LIST_ITEM_HEIGHT : GRID_ROW_HEIGHT),
        gap: GAP,
        overscan: 5, // Render 5 extra rows above/below viewport
        scrollMargin,
    });

    const virtualRows = rowVirtualizer.getVirtualItems();
    const totalSize = rowVirtualizer.getTotalSize();

    return (
        <div ref={listRef} className="relative w-full" style={{ height: `${totalSize}px` }}>
            {virtualRows.map((virtualRow) => {
                const rowItems = rows[virtualRow.index];
                return (
                    <div
                        key={virtualRow.key}
                        ref={rowVirtualizer.measureElement}
                        data-index={virtualRow.index}
                        className={cn(
                            'absolute top-0 start-0 w-full',
                            viewMode === 'grid'
                                ? 'grid grid-cols-1 @sm/main:grid-cols-2 @3xl/main:grid-cols-3 gap-4'
                                : '',
                        )}
                        style={{
                            transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                        }}
                    >
                        {rowItems.map((item) => (
                            <MemoizedItemCard
                                key={item.slug}
                                item={item}
                                viewMode={viewMode}
                                onDelete={() => onItemDelete(item.slug!)}
                                onUpdate={(updated) =>
                                    onItemUpdate({ ...updated, slug: item.slug })
                                }
                                picking={pickingOf(selection, item.slug)}
                            />
                        ))}
                    </div>
                );
            })}
        </div>
    );
}

function UnSlug(name: string) {
    return name
        .replace(/-/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase())
        .trim();
}

function sortItems(items: ItemData[]): ItemData[] {
    return [...items].sort((a, b) => {
        const aFeatured = !!a.featured;
        const bFeatured = !!b.featured;

        if (aFeatured !== bFeatured) {
            return aFeatured ? -1 : 1;
        }

        const orderA = typeof a.order === 'number' ? a.order : Number.POSITIVE_INFINITY;
        const orderB = typeof b.order === 'number' ? b.order : Number.POSITIVE_INFINITY;
        if (orderA !== orderB) {
            return orderA - orderB;
        }

        return a.name.localeCompare(b.name);
    });
}
