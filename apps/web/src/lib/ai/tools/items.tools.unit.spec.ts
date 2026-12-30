import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ addItem: vi.fn(), extractItemDetails: vi.fn() }));

vi.mock('@/app/actions/dashboard/items', () => ({
    addItem: mocks.addItem,
    extractItemDetails: mocks.extractItemDetails,
    removeItem: vi.fn(),
    updateItem: vi.fn(),
    checkItemHealth: vi.fn(),
}));
vi.mock('@/app/actions/dashboard/generator', () => ({
    generateItems: vi.fn(),
    regenerateMarkdown: vi.fn(),
}));
vi.mock('@/lib/api/work', () => ({ workAPI: {} }));

import { addItemTool } from './items.tools';

const PAGE = {
    name: 'Atlas',
    description: 'Maps of Europe',
    category: 'maps',
    brand: undefined,
    brand_logo_url: undefined,
};

async function itemSentFor(found: { tags: string[]; images: string[] }) {
    mocks.extractItemDetails.mockResolvedValue({ success: true, data: { ...PAGE, ...found } });
    mocks.addItem.mockResolvedValue({ status: 'success' });
    const input = { workId: 'work-1', sourceUrl: 'https://example.com/atlas' };
    const execute = addItemTool.execute as unknown as (args: unknown) => Promise<unknown>;
    await execute(input);
    const [, item] = mocks.addItem.mock.calls.at(-1) ?? [];
    return item;
}

describe('addItem in the chat', () => {
    beforeEach(() => vi.clearAllMocks());

    it('leaves out tags and pictures the page does not have, so an item keeps its own', async () => {
        const item = await itemSentFor({ tags: [], images: [] });

        expect(item.tags).toBeUndefined();
        expect(item.images).toBeUndefined();
    });

    it('sends the tags and pictures of the page', async () => {
        const images = ['https://example.com/atlas.png'];
        const item = await itemSentFor({ tags: ['europe'], images });

        expect(item.tags).toEqual(['europe']);
        expect(item.images).toEqual(images);
    });
});
