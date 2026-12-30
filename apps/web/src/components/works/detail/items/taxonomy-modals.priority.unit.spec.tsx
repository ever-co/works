import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string, values?: { fields?: string }) =>
        [key, values?.fields].filter(Boolean).join(' '),
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { CategoryModal } from './CategoryModal';
import { CollectionModal } from './CollectionModal';

const onSave = vi.fn();
const form = { isOpen: true, onClose: vi.fn(), onSave, existingNames: [] };
const stored = { id: 'plants', name: 'Plants', priority: 20 };

const MODALS = [
    [
        'CategoryModal',
        () => <CategoryModal {...form} category={stored} />,
        () => <CategoryModal {...form} category={null} />,
    ],
    [
        'CollectionModal',
        () => <CollectionModal {...form} collection={stored} />,
        () => <CollectionModal {...form} collection={null} />,
    ],
] as const;

describe.each(MODALS)('%s, the priority on a German page', (_name, modal, emptyModal) => {
    beforeEach(() => {
        onSave.mockReset();
        onSave.mockResolvedValue(true);
    });

    function saveWithPriority(typed: string) {
        render(modal());
        const field = screen.getByLabelText('priority');
        expect(field).toHaveDisplayValue('20');
        fireEvent.change(field, { target: { value: typed } });
        fireEvent.blur(field);
        fireEvent.click(screen.getByRole('button', { name: 'save' }));
        return field;
    }

    it.each([
        ['1.000', '1000', 1000],
        ['0', '0', 0],
        ['-3', '0', 0],
        ['', '', null],
    ])('takes "%s" as "%s"', async (typed, shown, priority) => {
        const field = saveWithPriority(typed);

        expect(field).toHaveDisplayValue(shown);
        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
        expect(onSave.mock.calls[0]![0].priority).toBe(priority);
    });

    it('leaves an empty priority out for a new entry', async () => {
        render(emptyModal());
        fireEvent.change(screen.getByLabelText(/^name/), { target: { value: 'Herbs' } });
        fireEvent.click(screen.getByRole('button', { name: 'create' }));

        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
        expect(onSave.mock.calls[0]![0].priority).toBeUndefined();
    });

    it('asks for a whole number instead of taking "1,5"', () => {
        expect(saveWithPriority('1,5')).toHaveDisplayValue('1,5');

        expect(screen.getByText('wholeNumbersNeeded priority')).toBeInTheDocument();
        expect(onSave).not.toHaveBeenCalled();
    });
});
