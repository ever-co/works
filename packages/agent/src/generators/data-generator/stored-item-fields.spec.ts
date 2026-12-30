import type { ItemData, MutableItemData } from '@ever-works/contracts';
import { keepFieldsSetByHand, keepStoredFields } from './stored-item-fields';

describe('stored item fields', () => {
    const stored: ItemData = {
        name: 'Tent One',
        description: 'A tent',
        source_url: 'https://example.com/tent-one',
        slug: 'tent-one',
        category: 'tents',
        tags: ['light'],
        collection: 'starter',
        featured: true,
        order: 2,
        images: ['https://example.com/tent.png'],
        badges: { license: { value: 'MIT' } } as unknown as ItemData['badges'],
        markdown: '# Tent One\n\nWritten by hand.',
        brand: 'North Camp',
        brand_logo_url: 'https://example.com/north.png',
    };

    const found = (extra: Partial<MutableItemData> = {}): MutableItemData => ({
        name: 'Tent One 2',
        description: 'A light tent',
        source_url: 'https://example.com/tent-one',
        slug: 'tent-one',
        category: 'uncategorized',
        tags: [],
        featured: false,
        brand: undefined,
        brand_logo_url: null,
        ...extra,
    });

    it('answers a new item as the run found it', () => {
        const item = found();

        expect(keepStoredFields(undefined, item)).toBe(item);
    });

    it('keeps every field the run has nothing for', () => {
        const { name: _name, description: _description, ...rest } = stored;

        expect(keepStoredFields(stored, found({ images: [], markdown: ' ' }))).toEqual({
            ...rest,
            name: 'Tent One 2',
            description: 'A light tent',
        });
    });

    it('takes what the run found', () => {
        const news = found({
            category: ['shelters'],
            tags: ['family'],
            collection: 'summer',
            featured: true,
            order: 0,
            images: ['https://example.com/new.png'],
            markdown: 'New text',
            brand: 'south-camp',
        });

        expect(keepStoredFields(stored, news)).toMatchObject(news);
    });

    it('never puts the logo of one brand beside another brand', () => {
        const kept = keepStoredFields(stored, found({ brand: 'south-camp' }));

        expect(kept.brand).toBe('south-camp');
        expect(kept.brand_logo_url).toBeNull();
    });

    it('keeps the brand as it is written when the run names the same one', () => {
        const kept = keepStoredFields(stored, found({ brand: 'north-camp' }));

        expect(kept.brand).toBe('North Camp');
        expect(kept.brand_logo_url).toBe('https://example.com/north.png');
    });

    it('takes a logo without a brand only when the item has none', () => {
        const logoOnly = found({ brand_logo_url: 'https://example.com/other.png' });
        const withoutLogo = { ...stored, brand_logo_url: undefined };

        expect(keepStoredFields(stored, logoOnly).brand_logo_url).toBe(
            'https://example.com/north.png',
        );
        expect(keepStoredFields(withoutLogo, logoOnly).brand_logo_url).toBe(
            'https://example.com/other.png',
        );
    });

    it('keeps a key it does not know and leaves the price to its own rule', () => {
        const withMore = { ...stored, price: '$24.00', updated_at: '2026-12-01', ribbon: 'New' };

        const kept = keepStoredFields(withMore, found());

        expect(kept).toHaveProperty('ribbon', 'New');
        expect(kept).not.toHaveProperty('price');
        expect(kept).not.toHaveProperty('updated_at');
    });

    describe('what somebody changed by hand', () => {
        const news = found({
            category: 'shelters',
            tags: ['family'],
            collection: 'summer',
            featured: true,
            images: ['https://example.com/new.png'],
            markdown: 'New text',
            brand: 'south-camp',
            brand_logo_url: 'https://example.com/south.png',
        });

        it('stays whatever the run found', () => {
            const edited_fields = ['name', 'description', 'category', 'collection', 'markdown'];
            const { name, description, category, collection, markdown } = stored;

            expect(keepStoredFields({ ...stored, edited_fields }, news)).toEqual({
                ...news,
                order: 2,
                badges: stored.badges,
                name,
                description,
                category,
                collection,
                markdown,
                edited_fields,
            });
        });

        it('stays empty when it was emptied', () => {
            const emptied = {
                ...stored,
                collection: undefined,
                featured: false,
                brand: undefined,
                brand_logo_url: null,
                edited_fields: ['collection', 'featured', 'brand'],
            };

            const kept = keepStoredFields(emptied, news);

            expect(kept.collection).toBeUndefined();
            expect(kept.featured).toBe(false);
            expect(kept.brand).toBeUndefined();
            expect(kept.brand_logo_url).toBeNull();
        });

        it('gets no logo from a run that names no brand', () => {
            const emptied = {
                ...stored,
                brand: undefined,
                brand_logo_url: null,
                edited_fields: ['brand'],
            };
            const logoOnly = found({ brand_logo_url: 'https://example.com/other.png' });

            expect(keepStoredFields(emptied, logoOnly).brand_logo_url).toBeNull();
        });

        it('stays in a sync, unless the source changed the field by hand too', () => {
            const mine = { ...stored, edited_fields: ['name', 'collection'] };
            const theirs = {
                ...stored,
                name: 'Tent 1',
                description: 'Their text',
                collection: 'winter',
                edited_fields: ['name'],
            };

            expect(keepFieldsSetByHand(mine, theirs)).toMatchObject({
                name: 'Tent 1',
                description: 'Their text',
                collection: 'starter',
                edited_fields: ['name', 'collection'],
            });
            expect(keepFieldsSetByHand(stored, theirs)).toBe(theirs);
        });
    });
});
