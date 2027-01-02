import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { SubmitItemDto } from '@/lib/api/types-only';
import type { ItemFormData } from './AddItemForm';
import type { SiteEntry } from './site-entry';

const mocks = vi.hoisted(() => ({
    addItem: vi.fn(),
    onItemAdded: vi.fn(),
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
}));

vi.mock('@/app/actions/dashboard/items', () => ({ addItem: mocks.addItem }));
vi.mock('sonner', () => ({ toast: { error: mocks.toastError, success: mocks.toastSuccess } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('./AddItemForm', () => ({
    AddItemForm: ({
        formData,
        setFormData,
    }: {
        formData: ItemFormData;
        setFormData: (data: ItemFormData) => void;
    }) => (
        <>
            <button
                type="button"
                onClick={() =>
                    setFormData({
                        ...formData,
                        name: 'Example tool',
                        description: 'A tool used in the example',
                        source_url: 'https://example.com',
                    })
                }
            >
                fill text fields
            </button>
            <button
                type="button"
                onClick={() =>
                    setFormData({
                        ...formData,
                        name: 'Weekly notes',
                        description: 'What changed this week',
                    })
                }
            >
                fill the texts without a link
            </button>
            <button
                type="button"
                onClick={() => setFormData({ ...formData, categories: ['tools'] })}
            >
                pick a category
            </button>
            <button
                type="button"
                onClick={() => setFormData({ ...formData, tags: ['maps'], featured: true })}
            >
                add a tag and the mark
            </button>
            <button type="button" onClick={() => setFormData({ ...formData, price: ' $24.00 ' })}>
                enter a price
            </button>
            <button
                type="button"
                onClick={() => setFormData({ ...formData, collection: 'editors-picks' })}
            >
                pick a collection
            </button>
            <input
                aria-label="name"
                value={formData.name}
                onChange={(event) => setFormData({ ...formData, name: event.target.value })}
            />
        </>
    ),
}));

import { AddItemModal } from './AddItemModal';

function renderModal(locale: string, entry?: SiteEntry) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <AddItemModal
                workId="work-1"
                entry={entry}
                categories={[]}
                isOpen
                onClose={vi.fn()}
                onItemAdded={mocks.onItemAdded}
            />
        </NextIntlClientProvider>,
    );
}

function submit(locale: string) {
    const label = localeMessages(locale).dashboard.workDetail.items.addModal.addItem;
    fireEvent.click(screen.getByRole('button', { name: label }));
}

describe('AddItemModal', () => {
    beforeEach(() => vi.clearAllMocks());
    afterEach(() => cleanup());

    it('asks for a category when only the category is missing', () => {
        renderModal('de');
        fireEvent.click(screen.getByRole('button', { name: 'fill text fields' }));

        submit('de');

        expect(mocks.toastError).toHaveBeenCalledWith('Mindestens eine Kategorie auswählen');
        expect(mocks.addItem).not.toHaveBeenCalled();
    });

    it('asks for the required fields while a text field is empty', () => {
        renderModal('de');

        submit('de');

        expect(mocks.toastError).toHaveBeenCalledWith(
            'Bitte füllen Sie alle erforderlichen Felder aus',
        );
        expect(mocks.addItem).not.toHaveBeenCalled();
    });

    const NAMED_ENTRIES = [
        ['posts', 'Add New Post', 'Add Post'],
        ['pages', 'Add New Page', 'Add Page'],
        ['articles', 'Add New Article', 'Add Article'],
    ] as const;

    it.each(NAMED_ENTRIES)('adds one of the %s without a link', async (entry, title, button) => {
        mocks.addItem.mockResolvedValue({ status: 'success' });
        renderModal('en', entry);
        expect(screen.getByRole('heading', { name: title })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'fill the texts without a link' }));
        fireEvent.click(screen.getByRole('button', { name: 'pick a category' }));

        fireEvent.click(screen.getByRole('button', { name: button }));

        await waitFor(() => expect(mocks.addItem).toHaveBeenCalled());
        const [, item] = mocks.addItem.mock.calls.at(-1) ?? [];
        expect(item).toMatchObject({ name: 'Weekly notes', slug: 'weekly-notes' });
        expect(item.source_url).toBeUndefined();
    });

    it('still asks for the link of an item that is no page of the site', () => {
        renderModal('de');
        fireEvent.click(screen.getByRole('button', { name: 'fill the texts without a link' }));
        fireEvent.click(screen.getByRole('button', { name: 'pick a category' }));

        submit('de');

        expect(mocks.toastError).toHaveBeenCalledWith(
            'Bitte füllen Sie alle erforderlichen Felder aus',
        );
        expect(mocks.addItem).not.toHaveBeenCalled();
    });

    async function itemSentFor(
        name: string,
        extraClick?: string,
        answer: object = {},
    ): Promise<SubmitItemDto> {
        mocks.addItem.mockResolvedValue({ status: 'success', ...answer });
        renderModal('de');
        fireEvent.click(screen.getByRole('button', { name: 'fill text fields' }));
        fireEvent.click(screen.getByRole('button', { name: 'pick a category' }));
        fireEvent.change(screen.getByLabelText('name'), { target: { value: name } });
        if (extraClick) {
            fireEvent.click(screen.getByRole('button', { name: extraClick }));
        }
        submit('de');
        await waitFor(() => expect(mocks.addItem).toHaveBeenCalled());
        const [, item] = mocks.addItem.mock.calls.at(-1) ?? [];
        cleanup();
        return item;
    }

    async function slugSentFor(name: string): Promise<string | undefined> {
        const item = await itemSentFor(name);
        return item.slug;
    }

    it('leaves out tags and the mark nobody set, so an item that is there keeps them', async () => {
        const item = await itemSentFor('Example tool');

        expect(item.tags).toBeUndefined();
        expect(item.featured).toBeUndefined();
    });

    it('sends the tags and the mark that somebody set', async () => {
        const item = await itemSentFor('Example tool', 'add a tag and the mark');

        expect(item.tags).toEqual(['maps']);
        expect(item.featured).toBe(true);
    });

    it('sends the price of a product, and none when the field is empty', async () => {
        expect((await itemSentFor('Mug', 'enter a price')).price).toBe('$24.00');
        expect((await itemSentFor('Plate')).price).toBeUndefined();
    });

    it('sends a collection only when somebody chose one', async () => {
        const without = await itemSentFor('Example tool');
        const inCollection = await itemSentFor('Example tool', 'pick a collection');

        expect(without.collection).toBeUndefined();
        expect(inCollection.collection).toBe('editors-picks');
    });

    it('hands a saved item to the list, and not one that waits in a pull request', async () => {
        const item = { slug: 'example-tool', name: 'Example tool' };

        await itemSentFor('Example tool', undefined, { item, pr_number: 7 });
        expect(mocks.onItemAdded).not.toHaveBeenCalled();

        await itemSentFor('Example tool', undefined, { item });
        await waitFor(() => expect(mocks.onItemAdded).toHaveBeenCalledWith(item));
    });

    it('makes the slug from the name', async () => {
        expect(await slugSentFor('Example tool, part 2')).toBe('example-tool-part-2');
    });

    it('gives two names in another alphabet two slugs, so neither replaces the other', async () => {
        const first = await slugSentFor('メモ');
        const second = await slugSentFor('地図');

        expect(first).toMatch(/^item-[a-z0-9]+$/);
        expect(second).toMatch(/^item-[a-z0-9]+$/);
        expect(second).not.toBe(first);
    });
});
