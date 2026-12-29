import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ loadItemsForList: vi.fn(), updateItem: vi.fn() }));

vi.mock('@/app/actions/dashboard/items', () => mocks);

import { createPutItemInCollectionTool } from './item-collection.tools';

const LIST = {
    items: [
        { slug: 'dome-tent', name: 'Dome tent' },
        { slug: 'tarp', name: 'Tarp', collection: 'winter' },
        { slug: 'stove-a', name: 'Stove' },
        { slug: 'stove-b', name: 'Stove' },
    ],
    collections: [
        { id: 'camping', name: 'Camping' },
        { id: 'winter', name: 'Winter' },
    ],
    categories: [],
    tags: [],
    itemsFailed: false,
    taxonomyFailed: false,
};

describe('putItemInCollection in the chat', () => {
    const userConfirmed = vi.fn();
    const put = (item: string, collection: string, confirmed?: boolean) => {
        const execute = createPutItemInCollectionTool(userConfirmed).execute as unknown as (
            args: unknown,
        ) => Promise<Record<string, unknown>>;
        return execute({ workId: 'work-1', item, collection, confirmed });
    };

    beforeEach(() => {
        vi.clearAllMocks();
        userConfirmed.mockReturnValue(true);
        mocks.loadItemsForList.mockResolvedValue(LIST);
        mocks.updateItem.mockResolvedValue({ status: 'success', message: 'Item updated' });
    });

    it('asks first, and changes the item after the yes', async () => {
        const card = await put('Dome Tent', 'camping');

        expect(card).toMatchObject({
            __confirmationRequired: true,
            confirmationKind: 'change',
            target: 'Dome tent',
            preview: 'Dome tent → Camping',
            args: { workId: 'work-1', item: 'Dome Tent', collection: 'camping' },
        });
        expect(mocks.updateItem).not.toHaveBeenCalled();

        const done = await put('Dome Tent', 'camping', true);

        expect(done).toMatchObject({ success: true, item: 'Dome tent', collection: 'Camping' });
        expect(mocks.updateItem).toHaveBeenCalledWith('work-1', {
            item_slug: 'dome-tent',
            collection: 'camping',
        });
    });

    it('does not take the yes of the assistant for the yes of the person', async () => {
        userConfirmed.mockReturnValue(false);

        const answer = await put('dome-tent', 'Camping', true);

        expect(answer.__confirmationRequired).toBe(true);
        expect(mocks.updateItem).not.toHaveBeenCalled();
    });

    it('shows the collection the item leaves', async () => {
        const card = await put('Tarp', 'Camping');

        expect(card.preview).toBe('Tarp: Winter → Camping');
    });

    it('says which of two items with one name it changes', async () => {
        const card = await put('stove-b', 'Camping');

        expect(card).toMatchObject({
            target: 'Stove (stove-b)',
            preview: 'Stove (stove-b) → Camping',
        });
    });

    it.each([
        ['Stove', 'Camping', '2 items have the name "Stove": stove-a, stove-b. Which one?'],
        ['tent', 'Camping', 'This Work has no item "tent". Similar names: Dome tent.'],
        ['Boat', 'Camping', 'This Work has no item "Boat".'],
        ['Tarp', 'Summer', 'This Work has no collection "Summer". It has: Camping, Winter.'],
    ])('answers what is wrong with "%s" into "%s"', async (item, collection, error) => {
        const answer = await put(item, collection, true);

        expect(answer).toEqual({ success: false, error });
        expect(mocks.updateItem).not.toHaveBeenCalled();
    });

    it('asks nothing for an item that is in the collection', async () => {
        const answer = await put('tarp', 'winter');

        expect(answer.message).toBe('"Tarp" is in the collection "Winter" already.');
        expect(mocks.updateItem).not.toHaveBeenCalled();
    });

    it('passes on why the API refused', async () => {
        const message = 'You may only read this Work';
        mocks.updateItem.mockResolvedValue({ status: 'error', message });

        expect(await put('dome-tent', 'camping', true)).toEqual({ success: false, error: message });
    });

    it('does not guess when the items cannot be read', async () => {
        mocks.loadItemsForList.mockResolvedValue({ ...LIST, items: [], itemsFailed: true });

        const answer = await put('dome-tent', 'camping', true);

        expect(answer.error).toContain('could not be read');
        expect(mocks.updateItem).not.toHaveBeenCalled();
    });
});
