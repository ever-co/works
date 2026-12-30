import { slugifyOrHash } from '../../utils/text.utils';
import { assignItemSlugs, type SluggedItem } from './item-slugs';

function itemOf(name: string, address: string, more: Partial<SluggedItem> = {}): SluggedItem {
    return { name, source_url: `https://example.com/${address}`, ...more };
}

describe('assignItemSlugs', () => {
    const C = itemOf('C', 'c', { slug: 'c' });
    const C_SHARP = itemOf('C#', 'c-sharp', { slug: 'c' });

    it('gives the names of one run that lead to one slug a slug each', () => {
        const slugs = assignItemSlugs([C, C_SHARP, itemOf('C++', 'cpp')], { existing: [] });

        expect(slugs).toEqual(['c', 'c-2', 'c-3']);
    });

    it.each([
        ['メモ', '地図'],
        ['Новая заметка', 'Старая заметка'],
        ['ملاحظة جديدة', 'خريطة'],
    ])('gives "%s" and "%s" their own slugs', (one, other) => {
        const slugs = assignItemSlugs([itemOf(one, 'one'), itemOf(other, 'two')], { existing: [] });

        expect(slugs).toEqual([slugifyOrHash(one, 'item'), slugifyOrHash(other, 'item')]);
        expect(slugs[0]).not.toBe(slugs[1]);
    });

    it('leaves an existing item with another name and source alone', () => {
        expect(assignItemSlugs([C_SHARP], { existing: [C] })).toEqual(['c-2']);
    });

    it('takes the next number when an earlier one is taken', () => {
        const existing = [C, { ...C_SHARP, slug: 'c-2' }];

        expect(assignItemSlugs([itemOf('C++', 'cpp')], { existing })).toEqual(['c-3']);
    });

    it('finds an existing item again in any order of the run', () => {
        const existing = [C, { ...C_SHARP, slug: 'c-2' }];

        expect(assignItemSlugs([C_SHARP, C], { existing })).toEqual(['c-2', 'c']);
    });

    it('finds an existing item again by its name when the run found another address', () => {
        const existing = [itemOf('Atlas', 'one', { slug: 'atlas' })];

        expect(assignItemSlugs([itemOf('Atlas', 'two')], { existing })).toEqual(['atlas']);
    });

    it('finds an existing item again by its slug when its name and address were corrected', () => {
        const edited_fields = ['name', 'source_url'];
        const existing = [itemOf('The C language', 'right', { slug: 'c', edited_fields })];

        expect(assignItemSlugs([C], { existing })).toEqual(['c']);
        expect(assignItemSlugs([C_SHARP], { existing })).toEqual(['c-2']);
    });

    it('finds the namesake with the same address first', () => {
        const existing = [
            itemOf('Atlas', 'one', { slug: 'atlas' }),
            itemOf('Atlas', 'two', { slug: 'atlas-2' }),
        ];

        expect(assignItemSlugs([itemOf('Atlas', 'two')], { existing })).toEqual(['atlas-2']);
    });

    it('finds an existing item again by its address when the name was corrected', () => {
        const existing = [itemOf('Disney', 'disney', { slug: 'disney' })];

        expect(assignItemSlugs([itemOf('Disney+', 'disney')], { existing })).toEqual(['disney']);
    });

    it('does not let a corrected name take the place of an item of the same run', () => {
        const existing = [itemOf('Disney', 'list', { slug: 'disney' })];
        const run = [itemOf('Disney+', 'list'), itemOf('Disney', 'list')];

        expect(assignItemSlugs(run, { existing })).toEqual(['disney-2', 'disney']);
    });

    it('keeps the slug that an item was sent with when its name and address are new', () => {
        const existing = [itemOf('Atals', 'atals', { slug: 'atals', description: 'Old maps' })];
        const corrected = itemOf('Atlas', 'atlas', { slug: 'atals', description: 'Old maps' });

        expect(assignItemSlugs([corrected], { existing })).toEqual(['atals']);
    });

    it('does not take one description for one item when the slug came from the name', () => {
        const description = 'A programming language';
        const existing = [{ ...C, description }];

        expect(assignItemSlugs([{ ...C_SHARP, description }], { existing })).toEqual(['c-2']);
    });

    it('gives the next number to an item whose own slug belongs to another one', () => {
        const existing = [itemOf('Atlas', 'atlas', { slug: 'maps' })];
        const run = [itemOf('Globe', 'globe', { slug: 'maps' })];

        expect(assignItemSlugs(run, { existing })).toEqual(['maps-2']);
    });

    it('leaves an item alone whose own name ends in a number', () => {
        const existing = [itemOf('Windows 11', 'windows', { slug: 'windows-11' })];
        const run = [itemOf('Windows', 'windows')];

        expect(assignItemSlugs(run, { existing })).toEqual(['windows']);
        expect(assignItemSlugs(run, { existing, isRecreate: true })).toEqual(['windows']);
    });

    it('finds an item again that was sent with the slug of another one', () => {
        const existing = [
            itemOf('Maps', 'maps', { slug: 'atlas' }),
            itemOf('Globe', 'globe', { slug: 'atlas-2' }),
        ];

        const slugs = assignItemSlugs([itemOf('Globe', 'globe', { slug: 'atlas' })], { existing });

        expect(slugs).toEqual(['atlas-2']);
    });

    it.each([
        ['Acme, Inc.', 'Acme Inc'],
        ['Next.js', 'NextJS'],
        ["Joe's Diner", 'Joe’s Diner'],
        ['Café Milano', 'Cafe\u0301 Milano'],
        ["Rock 'n' Roll", 'Rock ´n´ Roll'],
    ])('takes "%s" and "%s" for one item, at two addresses too', (one, other) => {
        const [slug] = assignItemSlugs([itemOf(one, 'one')], { existing: [] });
        const existing = [itemOf(one, 'one', { slug })];

        expect(assignItemSlugs([itemOf(other, 'two')], { existing })).toEqual([slug]);
        const run = [itemOf(one, 'one'), itemOf(other, 'two')];
        expect(assignItemSlugs(run, { existing: [] })).toEqual([slug, slug]);
    });

    it('does not take "10² Rooms" for "102 Rooms"', () => {
        const existing = [itemOf('10² Rooms', 'one', { slug: '102-rooms' })];

        expect(assignItemSlugs([itemOf('102 Rooms', 'two')], { existing })).toEqual([
            '102-rooms-2',
        ]);
    });

    it('does not take "Python 3.1" for "Python 31"', () => {
        const existing = [itemOf('Python 3.1', 'one', { slug: 'python-31' })];

        expect(assignItemSlugs([itemOf('Python 31', 'two')], { existing })).toEqual([
            'python-31-2',
        ]);
    });

    it('takes one name in one run for one item', () => {
        const run = [itemOf('Atlas', 'one'), itemOf('Atlas', 'two')];

        expect(assignItemSlugs(run, { existing: [] })).toEqual(['atlas', 'atlas']);
    });

    it('keeps an item where it is when its folder has no Latin letter in its name', () => {
        const existing = [itemOf('新しい メモ', 'memo', { slug: '-' })];

        expect(assignItemSlugs([itemOf('新しい メモ', 'memo')], { existing })).toEqual(['-']);
        expect(assignItemSlugs([itemOf('古い メモ', 'old')], { existing })).toEqual([
            slugifyOrHash('古い メモ', 'item'),
        ]);
    });

    it('finds an item stored without a name of its own again when the run brings the new slug', () => {
        const name = '新しい メモ';
        const existing = [itemOf(name, 'memo', { slug: '-' })];
        const run = [itemOf(name, 'memo', { slug: slugifyOrHash(name, 'item') })];

        expect(assignItemSlugs(run, { existing })).toEqual(['-']);
        expect(assignItemSlugs(run, { existing, isRecreate: true })).toEqual(['-']);
    });

    it('does not take the slug that a name gives for one the item was sent with', () => {
        const name = 'Новая заметка';
        const slug = slugifyOrHash(name, 'item');
        const description = 'A note';
        const existing = [itemOf('Синий чайник', 'kettle', { slug, description })];

        for (const sent of [slug, '-']) {
            const run = [itemOf(name, 'note', { slug: sent, description })];
            expect(assignItemSlugs(run, { existing })).toEqual([`${slug}-2`]);
        }
    });

    it('keeps the slugs of a Work that is created again, and gives away the ones left over', () => {
        const existing = [C, { ...C_SHARP, slug: 'c-2' }];

        const again = assignItemSlugs([C_SHARP, C], { existing, isRecreate: true });
        const others = assignItemSlugs([itemOf('C++', 'cpp')], { existing, isRecreate: true });

        expect(again).toEqual(['c-2', 'c']);
        expect(others).toEqual(['c']);
    });

    it('does not give away the slug of an item that a recreate leaves in place', () => {
        const slugs = assignItemSlugs([itemOf('C++', 'cpp')], {
            existing: [C],
            isRecreate: true,
            saved: new Set(['c']),
        });

        expect(slugs).toEqual(['c-2']);
    });

    it('copes with items that miss a name, an address or a slug', () => {
        const slugs = assignItemSlugs([{}, itemOf('Atlas', 'one')], { existing: [{}] });

        expect(slugs[1]).toBe('atlas');
        expect(slugs[0]).toMatch(/^item-[0-9a-f]{10}$/);
    });
});
