import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Collection, ItemData } from '@/lib/api/types-only';

const { loadItemsForList } = vi.hoisted(() => ({ loadItemsForList: vi.fn() }));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/dashboard/items', () => ({
    checkScreenshotAvailability: () => new Promise(() => {}),
    loadItemsForList,
}));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ work: { id: 'w-1', itemsCount: 1 } }),
    useWorkPermissions: () => ({ canEdit: true }),
}));
vi.mock('@tanstack/react-virtual', () => ({
    useVirtualizer: ({ count }: { count: number }) => ({
        getVirtualItems: () =>
            Array.from({ length: count }, (_, index) => ({ index, key: index, start: 0 })),
        getTotalSize: () => 200,
    }),
}));
vi.mock('./ItemCard', () => ({ ItemCard: ({ item }: { item: ItemData }) => <p>{item.name}</p> }));
vi.mock('./ItemsExportButton', () => ({ ItemsExportButton: () => null }));
vi.mock('./ItemsImportButton', () => ({ ItemsImportButton: () => null }));
vi.mock('./AddItemModal', async () => {
    const { useItemsContext } = await import('./ItemsContext');
    const lighthouse = { slug: 'lighthouse', name: 'Lighthouse', collection: 'editors-picks' };
    return {
        AddItemModal: ({ onItemAdded }: { onItemAdded: (item: ItemData) => void }) => {
            const names = useItemsContext().collections?.map((collection) => collection.name);
            return (
                <button onClick={() => onItemAdded(lighthouse as unknown as ItemData)}>
                    {`add to: ${names?.join(', ')}`}
                </button>
            );
        },
    };
});
vi.mock('./CollectionsTab', () => ({
    CollectionsTab: ({
        items,
        onCollectionsChange,
    }: {
        items: ItemData[];
        onCollectionsChange: (change: (collections: Collection[]) => Collection[]) => void;
    }) => (
        <button
            onClick={() =>
                onCollectionsChange((all) => [...all, { id: 'editors-picks', name: 'Best of' }])
            }
        >
            {`in collections: ${items.filter((item) => item.collection).length}`}
        </button>
    ),
}));

import { ItemsPageClient } from './ItemsPageClient';

function show(tab: string) {
    fireEvent.click(screen.getByRole('button', { name: `tabs.${tab}` }));
}

describe('the collections of a Work on its items page', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe() {}
                disconnect() {}
            },
        );
        loadItemsForList.mockResolvedValue({
            items: [{ slug: 'corner-cafe', name: 'Corner Cafe', category: 'cafes' }],
            categories: [],
            tags: [],
            collections: [],
            itemsFailed: false,
            taxonomyFailed: false,
        });
    });

    it('offers a collection that was just made, and counts the item that is put in it', async () => {
        render(<ItemsPageClient workId="w-1" />);
        await screen.findByText('Corner Cafe');
        expect(screen.getByRole('button', { name: 'add to:' })).toBeInTheDocument();

        show('collections');
        fireEvent.click(screen.getByRole('button', { name: 'in collections: 0' }));
        show('browseItems');
        fireEvent.click(screen.getByRole('button', { name: 'add to: Best of' }));
        expect(screen.getByText('Lighthouse')).toBeInTheDocument();
        expect(screen.getByText('Corner Cafe')).toBeInTheDocument();

        show('collections');
        expect(screen.getByRole('button', { name: 'in collections: 1' })).toBeInTheDocument();
    });

    it('takes an item that is added while another tab is open', async () => {
        render(<ItemsPageClient workId="w-1" />);
        await screen.findByText('Corner Cafe');

        show('collections');
        fireEvent.click(screen.getByRole('button', { name: 'add to:' }));

        expect(screen.getByRole('button', { name: 'in collections: 1' })).toBeInTheDocument();
    });
});
