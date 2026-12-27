import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { loadItemsForList, detail } = vi.hoisted(() => ({
    loadItemsForList: vi.fn(),
    detail: { work: {} as Record<string, unknown> },
}));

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
    useWorkDetail: () => detail,
    useWorkPermissions: () => ({ canEdit: true }),
}));
vi.mock('./ItemsList', () => ({
    ItemsList: ({ items }: { items: unknown[] }) => <p>{`${items.length} items`}</p>,
}));
vi.mock('./ItemsListSkeleton', () => ({ ItemsListSkeleton: () => null }));
vi.mock('./AddItemModal', () => ({ AddItemModal: () => null }));
vi.mock('./ItemsExportButton', () => ({ ItemsExportButton: () => null }));
vi.mock('./ItemsImportButton', () => ({ ItemsImportButton: () => null }));
vi.mock('./CategoriesTab', () => ({ CategoriesTab: () => <p>category list</p> }));
vi.mock('./TagsTab', () => ({ TagsTab: () => null }));
vi.mock('./CollectionsTab', () => ({ CollectionsTab: () => null }));
vi.mock('./SourceValidationSettingsCard', () => ({ SourceValidationSettingsCard: () => null }));
vi.mock('./ItemsEmptyState', () => ({ ItemsEmptyState: () => <p>no items yet</p> }));

import { ItemsPageClient } from './ItemsPageClient';

const taxonomy = { categories: [], tags: [], collections: [] };
const loaded = {
    ...taxonomy,
    items: [{ slug: 'pots', name: 'Pots' }],
    itemsFailed: false,
    taxonomyFailed: false,
};
const unreadable = { ...taxonomy, items: [], itemsFailed: true, taxonomyFailed: true };

describe('ItemsPageClient: a list that could not be read', () => {
    beforeEach(() => {
        loadItemsForList.mockReset();
        detail.work = { id: 'w-1', itemsCount: 40 };
    });

    it('says so instead of showing an empty Work, and loads the list on "Try again"', async () => {
        loadItemsForList.mockResolvedValueOnce(unreadable).mockResolvedValue(loaded);
        render(<ItemsPageClient workId="w-1" />);

        expect(await screen.findByText('listLoadFailed')).toBeInTheDocument();
        expect(screen.queryByText('no items yet')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'tryAgain' }));

        expect(await screen.findByText('1 items')).toBeInTheDocument();
        expect(screen.queryByText('listLoadFailed')).toBeNull();
    });

    it('says so for the categories too', async () => {
        loadItemsForList.mockResolvedValue({ ...loaded, taxonomyFailed: true });
        render(<ItemsPageClient workId="w-1" />);
        await screen.findByText('1 items');

        fireEvent.click(screen.getByRole('button', { name: 'tabs.categories' }));

        expect(screen.getByText('listLoadFailed')).toBeInTheDocument();
        expect(screen.queryByText('category list')).toBeNull();
    });

    it('keeps the start screen for a Work that was never generated', async () => {
        detail.work = { id: 'w-1' };
        loadItemsForList.mockResolvedValue(unreadable);
        render(<ItemsPageClient workId="w-1" />);

        expect(await screen.findByText('no items yet')).toBeInTheDocument();
    });

    it.each(['generating', 'error'])(
        'keeps the empty tabs of a new Work whose first generation is "%s"',
        async (status) => {
            detail.work = { id: 'w-1', generateStatus: { status } };
            loadItemsForList.mockResolvedValue({ ...loaded, items: [] });
            render(<ItemsPageClient workId="w-1" />);
            await screen.findByText('no items yet');

            fireEvent.click(screen.getByRole('button', { name: 'tabs.categories' }));

            expect(screen.getByText('category list')).toBeInTheDocument();
            expect(screen.queryByText('listLoadFailed')).toBeNull();
        },
    );

    it('shows the message for every Work when the request itself fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        detail.work = { id: 'w-1' };
        loadItemsForList.mockRejectedValue(new Error('offline'));
        render(<ItemsPageClient workId="w-1" />);

        expect(await screen.findByText('listLoadFailed')).toBeInTheDocument();
    });
});
