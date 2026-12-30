import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ItemData } from '@/lib/api/types-only';

const mocks = vi.hoisted(() => ({ updateItem: vi.fn(), error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/app/actions/dashboard/items', () => ({
    updateItem: mocks.updateItem,
    removeItem: vi.fn(),
    captureScreenshot: vi.fn(),
    checkItemHealth: vi.fn(),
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

import { ItemCard } from './ItemCard';
import { ItemsProvider } from './ItemsContext';

const messages = localeMessages('en');
const texts = messages.dashboard.workDetail.items;
const atlas = { slug: 'atlas', name: 'Atlas', tags: ['maps', 'travel'] } as unknown as ItemData;
const onUpdate = vi.fn();

function renderCard(item: ItemData, canEdit = true) {
    const context = {
        workId: 'work-1',
        canEdit,
        screenshotAvailable: false,
        screenshotProviders: [],
    };
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ItemsProvider value={context}>
                <ItemCard item={item} viewMode="list" onDelete={vi.fn()} onUpdate={onUpdate} />
            </ItemsProvider>
        </NextIntlClientProvider>,
    );
}

function openTags(item: ItemData = atlas) {
    renderCard(item);
    fireEvent.click(screen.getByRole('button', { name: texts.editTags }));
    return within(screen.getByRole('dialog'));
}

type TagsDialog = ReturnType<typeof openTags>;

function removeTag(dialog: TagsDialog, tag: string) {
    const name = texts.addModal.removeTag.replace('{tag}', tag);
    fireEvent.click(dialog.getByRole('button', { name }));
}

function typeTag(dialog: TagsDialog, tag: string) {
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: tag } });
}

function save(dialog: TagsDialog) {
    fireEvent.click(dialog.getByRole('button', { name: texts.updateItem }));
}

async function sentTags(): Promise<string[]> {
    await waitFor(() => expect(mocks.updateItem).toHaveBeenCalledTimes(1));
    const [, sent] = mocks.updateItem.mock.calls[0];
    return sent.tags;
}

describe('the tags of an item that is there already', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.updateItem.mockResolvedValue({ status: 'success', message: 'Item updated' });
    });

    it('sends an empty list when all of them are taken away', async () => {
        const dialog = openTags();
        removeTag(dialog, 'maps');
        removeTag(dialog, 'travel');
        save(dialog);

        expect(await sentTags()).toEqual([]);
        await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ tags: [] }));
        expect(mocks.success).toHaveBeenCalledWith(texts.updateSuccess);
    });

    it('shows the names of tags that are stored with an id, and adds one', async () => {
        const maps = { id: 'maps', name: 'Old maps' };
        const dialog = openTags({ ...atlas, tags: [maps] } as unknown as ItemData);
        typeTag(dialog, 'europe');
        fireEvent.keyDown(dialog.getByRole('textbox'), { key: 'Enter' });
        save(dialog);

        expect(await sentTags()).toEqual(['Old maps', 'europe']);
    });

    it.each([
        ['one word that is no list', 'maps', ['maps']],
        ['an empty line in the list', ['maps', null, ''], ['maps']],
        ['a number', ['maps', 2024], ['maps', '2024']],
        ['an id without a name', [{ id: 'maps' }], ['maps']],
        ['the same tag twice', ['maps', 'maps'], ['maps']],
    ])('opens for tags written by hand as %s', async (_form, tags, names) => {
        const dialog = openTags({ ...atlas, tags } as unknown as ItemData);
        typeTag(dialog, 'europe');
        save(dialog);

        expect(await sentTags()).toEqual([...names, 'europe']);
    });

    it('takes a tag that was typed and not added yet', async () => {
        const dialog = openTags();
        typeTag(dialog, 'europe');
        save(dialog);

        expect(await sentTags()).toEqual(['maps', 'travel', 'europe']);
    });

    it('sends nothing when no tag changed', async () => {
        save(openTags());

        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(mocks.updateItem).not.toHaveBeenCalled();
    });

    it('leaves the list as it is while the change is only a pull request', async () => {
        const dialog = openTags();
        removeTag(dialog, 'maps');
        fireEvent.click(dialog.getByRole('switch'));
        save(dialog);

        await waitFor(() => expect(mocks.updateItem).toHaveBeenCalledTimes(1));
        expect(mocks.updateItem).toHaveBeenCalledWith('work-1', {
            item_slug: 'atlas',
            tags: ['travel'],
            create_pull_request: true,
        });
        await waitFor(() => expect(mocks.success).toHaveBeenCalled());
        expect(onUpdate).not.toHaveBeenCalled();
    });

    it('stays open with the reason when the change was refused', async () => {
        mocks.updateItem.mockResolvedValue({ status: 'error', message: 'The branch is gone' });
        const dialog = openTags();
        removeTag(dialog, 'maps');
        save(dialog);

        await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('The branch is gone'));
        expect(screen.getByRole('dialog')).toBeTruthy();
        expect(onUpdate).not.toHaveBeenCalled();
    });

    it('offers nothing to somebody who may not edit', () => {
        renderCard(atlas, false);

        expect(screen.queryByRole('button', { name: texts.editTags })).toBeNull();
    });
});
