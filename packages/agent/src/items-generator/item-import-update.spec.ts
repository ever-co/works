import type { ItemData } from '@ever-works/contracts';
import { editedFieldsAfter } from '../generators/data-generator/edited-item-fields';
import { itemAfterImport } from './item-import-update';
import { ItemImportService } from './item-import.service';

const TEAPOT = {
    slug: 'teapot',
    name: 'Teapot',
    description: 'Holds a litre',
    source_url: 'https://example.com/teapot',
    category: ['kitchen'],
    tags: [{ id: 'tea', name: 'Tea' }],
    collection: 'spring',
    price: '$24.00',
    badges: { quality: { value: 'A' } },
    relations: [{ type: 'similar', item: 'kettle' }],
    featured: true,
    order: 3,
    brand: { id: 'acme', name: 'Acme', logo_url: 'https://example.com/acme.png' },
    images: ['https://example.com/teapot.png'],
    health: { status: 'healthy' },
    source_validation: { reachability_status: 'reachable', accuracy_status: 'accurate' },
    glaze: 'A key somebody added by hand',
    updated_at: '2026-11-02 10:00',
} as unknown as ItemData;

const { updated_at: _updatedAt, ...storedTeapot } = TEAPOT as ItemData & { updated_at: string };

/** The item as a file with these columns and cells leaves it, read as the wizard reads the file. */
function importOver(
    columns: Record<string, string>,
    stored: ItemData = TEAPOT,
): Record<string, unknown> {
    const required = {
        name: 'Teapot',
        description: 'Holds a litre',
        source_url: 'https://example.com/teapot',
        category: 'kitchen',
    };
    const cells = { ...required, ...columns };
    const csv = `${Object.keys(cells).join()}\n${Object.values(cells).join()}\n`;
    const service = new ItemImportService();
    const { validationResults } = service.validateRows(service.parseCSV(Buffer.from(csv)), {}, []);
    const [row] = validationResults;
    const checked = service.revalidateImportRowData(row.data, 0);
    return { ...itemAfterImport(stored, checked.data!, row.emptied) };
}

describe('an item that an import updates', () => {
    it('gets the new text and keeps everything the file has no column for', () => {
        expect(importOver({ description: 'Holds two litres' })).toEqual({
            ...storedTeapot,
            description: 'Holds two litres',
        });
    });

    it('stays as it is when the file says what the item says', () => {
        const columns = {
            tags: 'Tea',
            featured: 'true',
            order: '3',
            brand: 'Acme',
            brand_logo_url: 'https://example.com/acme.png',
            images: 'https://example.com/teapot.png',
        };
        expect(importOver(columns)).toEqual(storedTeapot);
    });

    it('takes a value away when its column is there and the cell is empty', () => {
        const emptied = { tags: '', featured: '', order: '', brand: '', images: '' };
        const item = importOver({ ...emptied, brand_logo_url: '' });

        expect(item).toMatchObject({ tags: [], featured: false, images: [], price: '$24.00' });
        expect(item.order).toBeUndefined();
        expect(item.brand).toBeUndefined();
        expect(item.brand_logo_url ?? null).toBeNull();
        expect(editedFieldsAfter(TEAPOT, item)).toEqual([
            'brand',
            'images',
            'tags',
            'featured',
            'order',
        ]);
    });

    it('keeps the other categories when the file has only the column for one', () => {
        const stored = { ...TEAPOT, category: ['kitchen', 'gifts'] } as ItemData;
        const categoryAfter = (columns: Record<string, string>) =>
            importOver(columns, stored).category;

        expect(categoryAfter({})).toEqual(['kitchen', 'gifts']);
        expect(categoryAfter({ category: 'tableware' })).toEqual(['tableware', 'gifts']);
        expect(categoryAfter({ categories: '' })).toEqual(['kitchen']);
        expect(categoryAfter({ categories: 'gifts;garden' })).toEqual(['gifts', 'garden']);
    });

    it('keeps the id of a tag that stays, next to a new one', () => {
        const { tags } = importOver({ tags: 'Tea;Gifts' });
        expect(tags).toEqual([
            { id: 'tea', name: 'Tea' },
            { id: 'gifts', name: 'Gifts' },
        ]);
    });

    it('checks the source again only when the file gives another one', () => {
        const moved = importOver({ source_url: 'https://example.com/pots/teapot' });

        expect(moved.health).toEqual({ status: 'unchecked' });
        expect(moved).not.toHaveProperty('source_validation');
        expect(importOver({ name: 'Tea pot' }).health).toEqual({ status: 'healthy' });
    });
});
