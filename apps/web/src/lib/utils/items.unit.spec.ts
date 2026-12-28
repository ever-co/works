import { describe, expect, it } from 'vitest';
import type { Category, ItemData } from '@/lib/api/types-only';
import { getCategoryChoices } from './items';

function itemsIn(...categories: unknown[]): ItemData[] {
    return categories.map((category) => ({ name: 'Item', category })) as unknown as ItemData[];
}

function categoriesWithIds(...ids: unknown[]): Category[] {
    return ids.map((id) => ({ id, name: `Category ${id}` })) as unknown as Category[];
}

describe('the categories an item can be put in', () => {
    it('are the ones the items have, then the ones no item has yet', () => {
        const items = itemsIn('Cafes', ['bars', 'Cafes']);
        const categories = categoriesWithIds('cafes', 'parks');
        expect(getCategoryChoices(items, categories)).toEqual(['Cafes', 'bars', 'parks']);
    });

    it('can be read from files where an id or a name is a number or missing', () => {
        const items = itemsIn(2025, [null, 'bars']);
        const categories = categoriesWithIds(2025, 2026, undefined);
        expect(getCategoryChoices(items, categories)).toEqual(['2025', 'bars', '2026']);
    });
});
