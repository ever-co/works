import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const ENTRIES = [NEW_NOTES, OLD_NOTES];

const TABS = [
    {
        answerKey: 'category',
        tab: <CategoriesTab workId="work-1" initialCategories={ENTRIES} items={[]} canEdit />,
        update: mocks.updateCategory,
        remove: mocks.deleteCategory,
    },
    {
        answerKey: 'tag',
        tab: <TagsTab workId="work-1" initialTags={ENTRIES} items={[]} canEdit />,
        update: mocks.updateTag,
        remove: mocks.deleteTag,
    },
    {
        answerKey: 'collection',
        tab: <CollectionsTab workId="work-1" initialCollections={ENTRIES} items={[]} canEdit />,
        update: mocks.updateCollection,
        remove: mocks.deleteCollection,
    },
];

describe.each(TABS)('two entries with one id: $answerKey', ({ answerKey, tab, update, remove }) => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal('confirm', () => true);
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
                {tab}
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

    it('leaves both rows out when they are deleted one right after the other', async () => {
        const answers: Array<() => void> = [];
        remove.mockImplementation(
            () => new Promise((resolve) => answers.push(() => resolve({ success: true }))),
        );
        fireEvent.click(buttonsOf(OLD_NOTES.name).trash);
        fireEvent.click(buttonsOf(NEW_NOTES.name).trash);

        await act(async () => answers.forEach((answer) => answer()));

        expect(screen.queryByText(NEW_NOTES.name)).toBeNull();
        expect(screen.queryByText(OLD_NOTES.name)).toBeNull();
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

        expect(screen.getByRole('status').textContent).toBe(NEW_NOTES.name.toLowerCase());
    });
});
