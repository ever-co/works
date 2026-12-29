import { useEffect, useState, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ItemData, ProviderOption } from '@/lib/api/types-only';

const mocks = vi.hoisted(() => ({
    captureScreenshot: vi.fn(),
    updateItem: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/app/actions/dashboard/items', () => ({
    captureScreenshot: mocks.captureScreenshot,
    updateItem: mocks.updateItem,
    removeItem: vi.fn(),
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
vi.mock('./EditDetailsDialog', () => ({ EditDetailsDialog: () => null }));
vi.mock('./ScreenshotProviderDialog', () => ({
    ScreenshotProviderDialog: ({ onConfirm }: { onConfirm: () => void }) => (
        <button type="button" onClick={onConfirm}>
            Take it
        </button>
    ),
}));

import { ItemActions } from './ItemActions';
import { ItemsProvider } from './ItemsContext';

const OLD = 'https://example.com/old.png';
const NEW = 'https://example.com/new.png';
const NOT_FOUND = "Item with slug 'atlas' not found";
const messages = localeMessages('en');
const { captureScreenshot: MENU_ENTRY, screenshot: texts } = messages.dashboard.workDetail.items;
const provider = { id: 'shots', name: 'Shots', configured: true } as unknown as ProviderOption;
const atlas = {
    slug: 'atlas',
    name: 'Atlas',
    source_url: 'https://example.com',
    images: [OLD],
} as unknown as ItemData;
const onShown = vi.fn<(item: ItemData) => void>();

function Row() {
    const [item, setItem] = useState(atlas);
    useEffect(() => onShown(item), [item]);
    return <ItemActions item={item} onUpdate={(update) => setItem({ ...item, ...update })} />;
}

async function takePicture() {
    fireEvent.click(screen.getByRole('button', { name: MENU_ENTRY }));
    fireEvent.click(screen.getByRole('button', { name: 'Take it' }));
    await waitFor(() => expect(mocks.captureScreenshot).toHaveBeenCalled());
}

describe('a screenshot of one item', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.captureScreenshot.mockResolvedValue({ success: true, imageUrl: NEW, message: 'ok' });
        mocks.updateItem.mockResolvedValue({ status: 'success', message: 'saved' });
        const context = {
            workId: 'work-1',
            canEdit: true,
            screenshotAvailable: true,
            screenshotProviders: [provider],
            activeScreenshotProvider: provider,
        };
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <ItemsProvider value={context}>
                    <Row />
                </ItemsProvider>
            </NextIntlClientProvider>,
        );
    });

    it('is saved on the item before it says so', async () => {
        await takePicture();

        await waitFor(() => expect(mocks.success).toHaveBeenCalledWith('ok'));
        expect(mocks.updateItem).toHaveBeenCalledExactlyOnceWith('work-1', {
            item_slug: 'atlas',
            images: [NEW, OLD],
        });
        const [savedAt] = mocks.updateItem.mock.invocationCallOrder;
        const [toldAt] = mocks.success.mock.invocationCallOrder;
        expect(savedAt).toBeLessThan(toldAt);
        expect(onShown.mock.lastCall?.[0].images).toEqual([NEW, OLD]);
    });

    it('that the item has already is not sent again', async () => {
        mocks.captureScreenshot.mockResolvedValue({ success: true, imageUrl: OLD, message: 'ok' });

        await takePicture();

        await waitFor(() => expect(mocks.success).toHaveBeenCalledWith('ok'));
        expect(mocks.updateItem).not.toHaveBeenCalled();
    });

    it('stays on screen when it was not saved, and can be saved again', async () => {
        mocks.updateItem.mockResolvedValueOnce({ status: 'error', message: NOT_FOUND });

        await takePicture();

        await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
        const [message, options] = mocks.error.mock.calls[0];
        expect(message).toBe(texts.notSaved);
        expect(options.description).toBe(NOT_FOUND);
        expect(options.action.label).toBe(texts.saveAgain);
        expect(onShown.mock.lastCall?.[0].images).toEqual([NEW, OLD]);
        expect(mocks.success).not.toHaveBeenCalled();

        await act(async () => options.action.onClick());

        expect(mocks.updateItem).toHaveBeenCalledTimes(2);
        expect(mocks.updateItem.mock.calls[1][1].images).toEqual([NEW, OLD]);
        expect(mocks.success).toHaveBeenCalledWith(texts.success);
    });
});
