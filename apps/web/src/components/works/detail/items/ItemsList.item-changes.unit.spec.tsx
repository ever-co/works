import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { loadItemsForList } = vi.hoisted(() => ({ loadItemsForList: vi.fn() }));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/items', () => ({
    checkScreenshotAvailability: () => new Promise(() => {}),
    loadItemsForList,
}));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ work: { id: 'w-1', itemsCount: 1 } }),
    useWorkPermissions: () => ({ canEdit: true }),
}));
vi.mock('@tanstack/react-virtual', () => ({
    useVirtualizer: () => ({
        getVirtualItems: () => [{ index: 0, key: 0, start: 0 }],
        getTotalSize: () => 200,
    }),
}));
vi.mock('./ItemCard', () => ({
    ItemCard: ({
        item,
        onUpdate,
    }: {
        item: { name: string };
        onUpdate: (update: { name: string }) => void;
    }) => <button onClick={() => onUpdate({ name: 'Corner Cafe' })}>{item.name}</button>,
}));
vi.mock('./AddItemModal', () => ({ AddItemModal: () => null }));
vi.mock('./ItemsExportButton', () => ({ ItemsExportButton: () => null }));
vi.mock('./ItemsImportButton', () => ({ ItemsImportButton: () => null }));
vi.mock('./CategoriesTab', () => ({
    CategoriesTab: ({ items }: { items: Array<{ name: string }> }) => (
        <p>{`counted: ${items[0].name}`}</p>
    ),
}));

import { ItemsPageClient } from './ItemsPageClient';

describe('an item that was changed in the list', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe() {}
                disconnect() {}
            },
        );
        loadItemsForList.mockResolvedValue({
            items: [{ slug: 'cornre-cafe', name: 'Cornre Cafe', category: 'cafes' }],
            categories: [{ id: 'cafes', name: 'Cafes' }],
            tags: [],
            collections: [],
            itemsFailed: false,
            taxonomyFailed: false,
        });
    });

    it('is still changed after a look at another tab, which counts it as changed too', async () => {
        render(<ItemsPageClient workId="w-1" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Cornre Cafe' }));

        fireEvent.click(screen.getByRole('button', { name: 'tabs.categories' }));
        expect(screen.getByText('counted: Corner Cafe')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'tabs.browseItems' }));
        expect(screen.getByRole('button', { name: 'Corner Cafe' })).toBeInTheDocument();
    });
});
