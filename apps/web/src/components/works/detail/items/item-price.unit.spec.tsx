import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemData } from '@/lib/api/types-only';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const mocks = vi.hoisted(() => ({ updateItem: vi.fn(), addItem: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/app/actions/dashboard/items', () => ({
    updateItem: mocks.updateItem,
    addItem: mocks.addItem,
    removeItem: vi.fn(),
    captureScreenshot: vi.fn(),
    checkItemHealth: vi.fn(),
    extractItemDetails: vi.fn(),
}));
vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
        <button type="button" onClick={onClick}>
            {children}
        </button>
    ),
}));
vi.mock('./MarkdownBodyField', () => ({ MarkdownBodyField: () => null }));
vi.mock('./ScreenshotProviderDialog', () => ({ ScreenshotProviderDialog: () => null }));

import { AddItemModal } from './AddItemModal';
import { ItemCard } from './ItemCard';
import { ItemsProvider } from './ItemsContext';
import { PriceField } from './PriceField';

const mug = {
    slug: 'mug',
    name: 'Mug',
    description: 'A mug',
    source_url: 'https://shop.example.com/mug',
    category: 'Kitchen',
    tags: [],
    price: '$24.00',
} as ItemData;

function renderIn(hasPrice: boolean, children: ReactNode) {
    const items = { workId: 'work-1', canEdit: true, screenshotAvailable: false, hasPrice };
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <ItemsProvider value={{ ...items, screenshotProviders: [] }}>{children}</ItemsProvider>
        </NextIntlClientProvider>,
    );
}

function renderCard(hasPrice: boolean, onUpdate = vi.fn()) {
    renderIn(
        hasPrice,
        <ItemCard item={mug} viewMode="grid" onDelete={vi.fn()} onUpdate={onUpdate} />,
    );
    return onUpdate;
}

function changePrice(price: string) {
    fireEvent.click(screen.getByRole('button', { name: 'Edit price' }));
    fireEvent.change(screen.getByLabelText('Price (Optional)'), { target: { value: price } });
    fireEvent.click(screen.getByRole('button', { name: 'Update item' }));
}

describe('the price of a product', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.updateItem.mockResolvedValue({ status: 'success' });
        mocks.addItem.mockResolvedValue({ status: 'success' });
    });
    afterEach(() => cleanup());

    it('is on the card of a product and can be changed there', async () => {
        const onUpdate = renderCard(true);
        expect(screen.getByText('$24.00')).toBeTruthy();

        changePrice(' $26.00 ');

        await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ price: '$26.00' }));
        expect(mocks.updateItem).toHaveBeenCalledWith('work-1', {
            item_slug: 'mug',
            price: '$26.00',
            create_pull_request: false,
        });
    });

    it('is taken away with an empty field', async () => {
        const onUpdate = renderCard(true);

        changePrice('');

        await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ price: undefined }));
        const [, change] = mocks.updateItem.mock.calls[0];
        expect(change.price).toBeNull();
    });

    it('has an example in the language of the page', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <PriceField value="" onChange={vi.fn()} />
            </NextIntlClientProvider>,
        );

        expect(screen.getByPlaceholderText(/^24,00\s\$$/)).toBeTruthy();
        expect(screen.getByText(/zum Beispiel 24,00\s\$\./)).toBeTruthy();
    });

    it('is nowhere on the card of any other Work', () => {
        renderCard(false);

        expect(screen.queryByText('$24.00')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Edit price' })).toBeNull();
    });

    it('has a field in the add form of a store only', () => {
        const form = <AddItemModal workId="work-1" categories={[]} isOpen onClose={vi.fn()} />;
        renderIn(true, form);
        expect(screen.getByLabelText('Price (Optional)')).toBeTruthy();
        cleanup();

        renderIn(false, form);
        expect(screen.queryByLabelText('Price (Optional)')).toBeNull();
    });
});
