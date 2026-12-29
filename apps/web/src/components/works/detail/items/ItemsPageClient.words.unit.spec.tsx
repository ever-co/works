import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const mocks = vi.hoisted(() => ({ work: { id: 'w-1', kind: 'blog' }, loadItems: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/items', () => ({
    checkScreenshotAvailability: () => new Promise(() => {}),
    loadItemsForList: mocks.loadItems,
}));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ work: mocks.work }),
    useWorkPermissions: () => ({ canEdit: true }),
}));
vi.mock('./ItemCard', () => ({ ItemCard: () => null }));
vi.mock('./AddItemForm', () => ({ AddItemForm: () => null }));
vi.mock('./ItemsExportButton', () => ({ ItemsExportButton: () => null }));
vi.mock('./ItemsImportButton', () => ({ ItemsImportButton: () => null }));
vi.mock('./CategoriesTab', () => ({ CategoriesTab: () => null }));
vi.mock('./TagsTab', () => ({ TagsTab: () => null }));
vi.mock('./CollectionsTab', () => ({ CollectionsTab: () => null }));
vi.mock('./SourceValidationSettingsCard', () => ({ SourceValidationSettingsCard: () => null }));

import { ItemsPageClient } from './ItemsPageClient';

const hello = { slug: 'hello', name: 'Hello', description: 'Hi', source_url: '/blog/hello' };

function open(kind: string, items: unknown[] = []) {
    mocks.work.kind = kind;
    const taxonomy = { categories: [], tags: [], collections: [] };
    mocks.loadItems.mockResolvedValue({
        items,
        ...taxonomy,
        itemsFailed: false,
        taxonomyFailed: false,
    });
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <ItemsPageClient workId="w-1" />
        </NextIntlClientProvider>,
    );
}

describe('ItemsPageClient: the words of each kind of Work', () => {
    it.each([
        ['blog', 'Posts', 'Add Post', 'No posts yet'],
        ['website', 'Pages', 'Add Page', 'No pages yet'],
        ['knowledge-base', 'Articles', 'Add Article', 'No articles yet'],
        ['store', 'Products', 'Add Product', 'No products yet'],
        ['directory', 'Work Items', 'Add Item', 'No Items Yet'],
        ['a-kind-of-tomorrow', 'Work Items', 'Add Item', 'No Items Yet'],
    ])('%s: %s', async (kind, heading, add, empty) => {
        open(kind);

        expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: add })).toBeInTheDocument();
        expect(await screen.findByRole('heading', { level: 3, name: empty })).toBeInTheDocument();
    });

    it('searches and counts posts in a blog', async () => {
        open('blog', [hello]);

        expect(await screen.findByPlaceholderText('Search posts...')).toBeInTheDocument();
        expect(screen.getByText('Showing 1 of 1')).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent(/item/i);
    });
});
