import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ItemData } from '@/lib/api/types-only';

const mocks = vi.hoisted(() => ({
    changeItemsTogether: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({}) }));
vi.mock('@/app/actions/dashboard/items', () => ({
    changeItemsTogether: mocks.changeItemsTogether,
}));
vi.mock('./ItemActions', () => ({ ItemActions: () => <button type="button">menu</button> }));
vi.mock('@tanstack/react-virtual', () => ({
    useVirtualizer: ({ count }: { count: number }) => ({
        getVirtualItems: () =>
            Array.from({ length: count }, (_, index) => ({ index, key: index, start: 0 })),
        getTotalSize: () => 400,
    }),
}));

import { ItemsProvider } from './ItemsContext';
import { ItemsList } from './ItemsList';

const messages = localeMessages('en');
const items = messages.dashboard.workDetail.items;
const texts = items.selectSeveral;
const ITEMS = [
    { slug: 'clay-pot', name: 'Clay Pot', category: 'pots', featured: true },
    { slug: 'herb-box', name: 'Herb Box', category: 'boxes' },
    { slug: 'tea-tin', name: 'Tea Tin', category: 'boxes' },
] as unknown as ItemData[];

function filled(text: string, values: Record<string, string | number>): string {
    return Object.entries(values).reduce(
        (result, [name, value]) => result.replace(`{${name}}`, String(value)),
        text,
    );
}

function renderList(canEdit = true) {
    const context = { workId: 'w-1', canEdit, screenshotAvailable: false, screenshotProviders: [] };
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ItemsProvider value={context}>
                <ItemsList items={ITEMS} />
            </ItemsProvider>
        </NextIntlClientProvider>,
    );
}

function click(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
}

function box(name: string) {
    return screen.getByRole('checkbox', { name: filled(texts.selectItem, { name }) });
}

function selectAllShown(count: number) {
    click(filled(texts.selectShown, { count }));
}

describe('selecting several items', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe() {}
                disconnect() {}
            },
        );
        mocks.changeItemsTogether.mockReset().mockResolvedValue({ failures: [] });
        mocks.success.mockReset();
        mocks.error.mockReset();
    });

    it('is not offered to somebody who may only look', () => {
        renderList(false);
        expect(screen.queryByRole('button', { name: texts.start })).toBeNull();
    });

    it('puts a box in place of the menus, and the menus back at the end', () => {
        renderList();
        click(texts.start);
        expect(screen.getAllByRole('checkbox')).toHaveLength(3);
        expect(screen.queryByText('menu')).toBeNull();

        click(texts.stop);
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.getAllByText('menu')).toHaveLength(3);
    });

    it('deletes the selected items after one question that names them', async () => {
        renderList();
        click(texts.start);
        fireEvent.click(box('Herb Box'));
        fireEvent.click(box('Tea Tin'));
        click(items.delete);

        const dialog = within(screen.getByRole('dialog'));
        expect(dialog.getByText('Herb Box')).toBeInTheDocument();
        expect(mocks.changeItemsTogether).not.toHaveBeenCalled();
        fireEvent.click(
            dialog.getByRole('button', { name: filled(texts.deleteConfirm, { count: 2 }) }),
        );

        await waitFor(() => expect(screen.queryByText('Tea Tin')).toBeNull());
        const slugs = ['herb-box', 'tea-tin'];
        expect(mocks.changeItemsTogether).toHaveBeenCalledWith('w-1', 'delete', slugs);
        expect(screen.getByText('Clay Pot')).toBeInTheDocument();
        expect(mocks.success).toHaveBeenCalledWith(filled(texts.deleted, { count: 2 }));
    });

    it('keeps an item that failed selected, with its name and the reason', async () => {
        const failure = { item_slug: 'tea-tin', message: 'The file is locked' };
        mocks.changeItemsTogether.mockResolvedValue({ failures: [failure] });
        renderList();
        click(texts.start);
        selectAllShown(3);
        click(texts.feature);

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Tea Tin: The file is locked');
        expect(box('Tea Tin')).toBeChecked();
        expect(box('Herb Box')).not.toBeChecked();
        // Clay Pot was featured already, so nothing is written for it
        const slugs = ['herb-box', 'tea-tin'];
        expect(mocks.changeItemsTogether).toHaveBeenCalledWith('w-1', 'feature', slugs);
        expect(mocks.success).toHaveBeenCalledWith(filled(texts.featured, { count: 1 }));
    });

    it('stops telling about a failed item that is no longer selected', async () => {
        const failures = ['herb-box', 'tea-tin'].map((item_slug) => ({ item_slug, message: 'No' }));
        mocks.changeItemsTogether.mockResolvedValue({ failures });
        renderList();
        click(texts.start);
        selectAllShown(3);
        click(texts.feature);

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(filled(texts.failed, { count: 2 }));
        fireEvent.click(box('Herb Box'));
        expect(alert).toHaveTextContent(filled(texts.failed, { count: 1 }));
        expect(alert).not.toHaveTextContent('Herb Box');

        click(texts.clear);
        fireEvent.click(box('Clay Pot'));
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('tells about items that failed after somebody left the list', async () => {
        let answer: (result: object) => void = () => {};
        mocks.changeItemsTogether.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        const { unmount } = renderList();
        click(texts.start);
        fireEvent.click(box('Tea Tin'));
        click(texts.feature);
        unmount();
        answer({ failures: [{ item_slug: 'tea-tin', message: 'The file is locked' }] });

        await waitFor(() =>
            expect(mocks.error).toHaveBeenCalledWith(filled(texts.notChanged, { count: 1 }), {
                description: 'Tea Tin: The file is locked',
            }),
        );
        expect(mocks.success).not.toHaveBeenCalled();
    });

    it('offers only the mark that would change something', () => {
        renderList();
        click(texts.start);
        const feature = screen.getByRole('button', { name: texts.feature });
        const unfeature = screen.getByRole('button', { name: texts.unfeature });
        expect(feature).toBeDisabled();
        expect(unfeature).toBeDisabled();

        fireEvent.click(box('Clay Pot'));
        expect(feature).toBeDisabled();
        expect(unfeature).toBeEnabled();

        fireEvent.click(box('Clay Pot'));
        fireEvent.click(box('Herb Box'));
        expect(feature).toBeEnabled();
        expect(unfeature).toBeDisabled();
    });

    it('selects only what the search shows and forgets it when the search changes', () => {
        renderList();
        click(texts.start);
        const search = screen.getByPlaceholderText(items.searchPlaceholder);
        fireEvent.change(search, { target: { value: 'box' } });
        selectAllShown(1);
        expect(screen.getByText(filled(texts.selected, { count: 1 }))).toBeInTheDocument();

        fireEvent.change(search, { target: { value: '' } });
        expect(screen.getByText(filled(texts.selected, { count: 0 }))).toBeInTheDocument();
        expect(screen.getByRole('button', { name: items.delete })).toBeDisabled();
    });
});
