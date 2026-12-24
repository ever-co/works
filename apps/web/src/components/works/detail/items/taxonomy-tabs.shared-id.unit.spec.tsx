import type { ComponentType } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const mocks = vi.hoisted(() => ({
    updateCategory: vi.fn(),
    deleteCategory: vi.fn(),
    updateTag: vi.fn(),
    deleteTag: vi.fn(),
    updateCollection: vi.fn(),
    deleteCollection: vi.fn(),
}));

interface ModalProps {
    isOpen: boolean;
    onSave: (data: { name: string }) => Promise<boolean>;
    existingNames: string[];
}

function modal({ isOpen, onSave, existingNames }: ModalProps) {
    if (!isOpen) {
        return null;
    }
    return (
        <>
            <button type="button" onClick={() => onSave({ name: 'Архив' })}>
                save as Архив
            </button>
            <output>{existingNames.join(', ')}</output>
        </>
    );
}

vi.mock('@/app/actions/dashboard/taxonomy', () => mocks);
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('./CategoryModal', () => ({ CategoryModal: (props: ModalProps) => modal(props) }));
vi.mock('./TagModal', () => ({ TagModal: (props: ModalProps) => modal(props) }));
vi.mock('./CollectionModal', () => ({ CollectionModal: (props: ModalProps) => modal(props) }));

import { CategoriesTab } from './CategoriesTab';
import { CollectionsTab } from './CollectionsTab';
import { TagsTab } from './TagsTab';

const NEW_NOTES = { id: '-', name: 'Новые заметки' };
const OLD_NOTES = { id: '-', name: 'Старые заметки' };

const TABS = [
    {
        Tab: CategoriesTab as ComponentType<Record<string, unknown>>,
        listProp: 'initialCategories',
        answerKey: 'category',
        update: mocks.updateCategory,
        remove: mocks.deleteCategory,
    },
    {
        Tab: TagsTab as ComponentType<Record<string, unknown>>,
        listProp: 'initialTags',
        answerKey: 'tag',
        update: mocks.updateTag,
        remove: mocks.deleteTag,
    },
    {
        Tab: CollectionsTab as ComponentType<Record<string, unknown>>,
        listProp: 'initialCollections',
        answerKey: 'collection',
        update: mocks.updateCollection,
        remove: mocks.deleteCollection,
    },
];

describe.each(TABS)('two entries with one id: $listProp', (tab) => {
    const { Tab, listProp, answerKey, update, remove } = tab;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal('confirm', () => true);
        const list = { [listProp]: [NEW_NOTES, OLD_NOTES] };
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
                <Tab workId="work-1" items={[]} canEdit {...list} />
            </NextIntlClientProvider>,
        );
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    function buttonsOf(name: string) {
        const row = screen.getByText(name).closest('tr') as HTMLElement;
        const [edit, trash] = within(row).getAllByRole('button');
        return { edit, trash };
    }

    it('deletes the row that was clicked and keeps the other one', async () => {
        remove.mockResolvedValue({ success: true });

        fireEvent.click(buttonsOf(OLD_NOTES.name).trash);

        await waitFor(() => expect(screen.queryByText(OLD_NOTES.name)).toBeNull());
        expect(screen.getByText(NEW_NOTES.name)).toBeTruthy();
        expect(remove).toHaveBeenCalledWith('work-1', '-', OLD_NOTES.name);
    });

    it('renames the row that was clicked and keeps the other one', async () => {
        update.mockResolvedValue({ success: true, [answerKey]: { id: '-', name: 'Архив' } });

        fireEvent.click(buttonsOf(OLD_NOTES.name).edit);
        fireEvent.click(screen.getByRole('button', { name: 'save as Архив' }));

        await waitFor(() => expect(screen.getByText('Архив')).toBeTruthy());
        expect(screen.getByText(NEW_NOTES.name)).toBeTruthy();
        expect(screen.queryByText(OLD_NOTES.name)).toBeNull();
        expect(update).toHaveBeenCalledWith('work-1', '-', { name: 'Архив' }, OLD_NOTES.name);
    });

    it('knows the name of the other row as taken', () => {
        fireEvent.click(buttonsOf(OLD_NOTES.name).edit);

        expect(screen.getByRole('status').textContent).toContain(NEW_NOTES.name);
        expect(screen.getByRole('status').textContent).not.toContain(OLD_NOTES.name);
    });
});
