import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { Collection, ItemData } from '@/lib/api/types-only';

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
const post = {
    slug: 'cornre-cafe',
    name: 'Cornre Cafe',
    description: 'Coffee and cake',
    source_url: '/posts/cornre-cafe',
    category: 'restaurants',
    images: ['https://example.com/a.png', 'https://example.com/b.png'],
} as unknown as ItemData;
const onUpdate = vi.fn();

function openDetails(item: ItemData = post, collections: Collection[] = [], more = {}) {
    const context = {
        workId: 'work-1',
        canEdit: true,
        categoryChoices: ['restaurants', 'cafes'],
        collections,
        screenshotAvailable: false,
        screenshotProviders: [],
        ...more,
    };
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ItemsProvider value={context}>
                <ItemCard item={item} viewMode="list" onDelete={vi.fn()} onUpdate={onUpdate} />
            </ItemsProvider>
        </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: texts.editDetails.title }));
    return within(screen.getByRole('dialog'));
}

type Details = ReturnType<typeof openDetails>;

function type(dialog: Details, label: string, value: string) {
    fireEvent.change(dialog.getByLabelText(label), { target: { value } });
}

function save(dialog: Details) {
    fireEvent.click(dialog.getByRole('button', { name: texts.updateItem }));
}

describe('the details of an item that is there already', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.updateItem.mockResolvedValue({ status: 'success', message: 'Item updated' });
    });

    it('sends only what changed, so a post keeps the path of its site as its link', async () => {
        const dialog = openDetails();
        type(dialog, `${texts.addModal.name} *`, ' Corner Cafe ');
        save(dialog);

        await waitFor(() =>
            expect(mocks.updateItem).toHaveBeenCalledWith('work-1', {
                item_slug: 'cornre-cafe',
                name: 'Corner Cafe',
                create_pull_request: false,
            }),
        );
        await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ name: 'Corner Cafe' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('says which fields a run leaves alone, and hands on what the server answers', async () => {
        const answer = { edited_fields: ['name', 'description'] };
        mocks.updateItem.mockResolvedValue({ status: 'success', message: 'ok', item: answer });
        const dialog = openDetails({ ...post, edited_fields: ['name'] });
        expect(dialog.getAllByText(texts.changedByHand)).toHaveLength(1);

        type(dialog, `${texts.addModal.description} *`, 'Coffee, cake and tea');
        save(dialog);

        await waitFor(() =>
            expect(onUpdate).toHaveBeenCalledWith({
                description: 'Coffee, cake and tea',
                edited_fields: ['name', 'description'],
            }),
        );
    });

    it('speaks of a post in a blog, and shows the link of a post as the example', () => {
        const dialog = openDetails(post, [], { itemsName: 'posts' });

        expect(dialog.getByLabelText(`${texts.addEntry.titleLabel} *`)).toHaveValue('Cornre Cafe');
        expect(dialog.getByLabelText(`${texts.addEntry.shortDescription} *`)).toBeInTheDocument();
        expect(dialog.getByPlaceholderText('https://example.com/my-post')).toBeInTheDocument();
    });

    it('says what is missing instead of sending it', () => {
        const dialog = openDetails();
        type(dialog, `${texts.addModal.name} *`, '  ');
        type(dialog, texts.addModal.sourceUrl, 'example');
        save(dialog);

        expect(dialog.getByText(texts.editDetails.required)).toBeInTheDocument();
        expect(dialog.getByText(texts.addModal.errors.invalidUrl)).toBeInTheDocument();
        expect(mocks.updateItem).not.toHaveBeenCalled();
    });

    it('takes an image away, and one that was typed and not added yet in', async () => {
        const dialog = openDetails();
        const remove = texts.editDetails.removeImage.replace('{url}', 'https://example.com/a.png');
        fireEvent.click(dialog.getByRole('button', { name: remove }));
        type(dialog, texts.addModal.images, 'https://example.com/c.png');
        save(dialog);

        await waitFor(() => expect(mocks.updateItem).toHaveBeenCalledTimes(1));
        expect(mocks.updateItem.mock.calls[0][1].images).toEqual([
            'https://example.com/b.png',
            'https://example.com/c.png',
        ]);
    });

    describe('its collection', () => {
        const picks = { id: 'editors-picks', name: "Editor's picks" };
        const field = texts.collectionField;

        async function choose(from: string, to: string) {
            fireEvent.click(screen.getByRole('button', { name: `${field.label}: ${from}` }));
            fireEvent.click(await screen.findByRole('option', { name: to }));
        }

        it('can be chosen when the file gives a number or nothing as the id of one', async () => {
            const byHand = [picks, { id: 7, name: 'Seven' }, { name: 'No id' }] as Collection[];
            openDetails({ ...post, collection: 7 } as unknown as ItemData, byHand);

            fireEvent.click(screen.getByRole('button', { name: `${field.label}: Seven` }));
            const offered = await screen.findAllByRole('option');
            expect(offered.map((option) => option.textContent)).toEqual([
                field.none,
                picks.name,
                'Seven',
            ]);
        });

        it('is not asked for in a Work without collections', () => {
            const dialog = openDetails();
            expect(dialog.queryByText(field.label)).toBeNull();
            expect(dialog.getByText(texts.editDetails.description)).toBeInTheDocument();
        });

        it('is named among the things to correct', () => {
            const dialog = openDetails(post, [picks]);
            const sentence = texts.editDetails.descriptionWithCollection;
            expect(sentence).toContain('the collection');
            expect(dialog.getByText(sentence)).toBeInTheDocument();
        });

        it('is set to one of the Work', async () => {
            const dialog = openDetails(post, [picks]);
            await choose(field.none, picks.name);
            save(dialog);

            await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ collection: picks.id }));
            expect(mocks.updateItem).toHaveBeenCalledWith('work-1', {
                item_slug: 'cornre-cafe',
                collection: picks.id,
                create_pull_request: false,
            });
        });

        it('is taken away with an empty choice', async () => {
            const dialog = openDetails({ ...post, collection: picks.id }, [picks]);
            await choose(picks.name, field.none);
            save(dialog);

            await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ collection: undefined }));
            expect(mocks.updateItem.mock.calls[0][1].collection).toBe('');
        });
    });

    it('leaves the list as it is while the change is only a pull request', async () => {
        const dialog = openDetails();
        type(dialog, `${texts.addModal.name} *`, 'Corner Cafe');
        fireEvent.click(dialog.getByRole('switch'));
        save(dialog);

        await waitFor(() => expect(mocks.success).toHaveBeenCalledWith('Item updated'));
        expect(onUpdate).not.toHaveBeenCalled();
    });

    it('stays open with the reason when the change was refused', async () => {
        mocks.updateItem.mockResolvedValue({ status: 'error', message: 'The branch is gone' });
        const dialog = openDetails();
        type(dialog, `${texts.addModal.name} *`, 'Corner Cafe');
        save(dialog);

        await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('The branch is gone'));
        expect(screen.getByRole('dialog')).toBeTruthy();
    });
});
