import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/items', () => ({
    checkScreenshotAvailability: () => new Promise(() => {}),
    loadItemsForList: () => new Promise(() => {}),
}));
vi.mock('@/app/actions/dashboard/item-runs', () => ({}));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ work: { id: 'w-1' } }),
    useWorkPermissions: () => ({ canEdit: true }),
}));
vi.mock('./ItemsList', () => ({ ItemsList: () => null }));
vi.mock('./ItemsListSkeleton', () => ({ ItemsListSkeleton: () => null }));
vi.mock('./AddItemModal', () => ({ AddItemModal: () => null }));
vi.mock('./ItemsExportButton', () => ({ ItemsExportButton: () => null }));
vi.mock('./ItemsImportButton', () => ({ ItemsImportButton: () => null }));
vi.mock('./CategoriesTab', () => ({ CategoriesTab: () => null }));
vi.mock('./TagsTab', () => ({ TagsTab: () => null }));
vi.mock('./CollectionsTab', () => ({ CollectionsTab: () => null }));
vi.mock('./SourceValidationSettingsCard', () => ({ SourceValidationSettingsCard: () => null }));
vi.mock('./ItemsEmptyState', () => ({ ItemsEmptyState: () => null }));

import { ItemsPageClient } from './ItemsPageClient';

describe('ItemsPageClient: the head on a phone', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('moves the buttons under the text instead of squeezing the text', () => {
        render(<ItemsPageClient workId="w-1" />);
        const text = screen.getByRole('heading', { level: 2, name: 'title' }).parentElement;
        expect(text).toHaveClass('min-w-0', 'flex-1', 'basis-60');
        expect(text?.parentElement).toHaveClass('flex-wrap');
        expect(screen.getByRole('button', { name: 'addItem' }).parentElement).toHaveClass(
            'flex-wrap',
        );
    });

    it('scrolls the row of views in itself instead of the whole page', () => {
        render(<ItemsPageClient workId="w-1" />);
        const views = screen.getByRole('navigation', { name: 'tabs.navigationLabel' });
        expect(views.parentElement).toHaveClass('max-w-full', 'overflow-x-auto');
    });

    it('brings a chosen view past the edge of the row fully into sight', () => {
        vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockReturnValue(
            new DOMRect(0, 0, 340, 40),
        );
        vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockReturnValue(
            new DOMRect(310, 0, 90, 30),
        );
        render(<ItemsPageClient workId="w-1" />);
        const row = screen.getByRole('navigation', { name: 'tabs.navigationLabel' }).parentElement!;
        row.scrollLeft = 0;

        fireEvent.click(screen.getByRole('button', { name: 'tabs.tags' }));

        expect(row.scrollLeft).toBe(60);
    });
});
