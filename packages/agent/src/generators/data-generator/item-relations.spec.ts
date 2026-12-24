import type { ItemRelation } from '@ever-works/contracts';
import {
    MAX_ITEM_RELATIONS,
    indexRelationTargets,
    mergeItemRelations,
    normalizeItemRelations,
    withItemRelations,
    type ItemRelationScope,
} from './item-relations';

describe('item relations', () => {
    const targets = indexRelationTargets([
        { name: 'Flowpilot', slug: 'flowpilot' },
        { name: 'Relaybox Cloud', slug: 'relaybox' },
        { name: 'Taskloom' },
    ]);
    const scope: ItemRelationScope = { selfSlug: 'flowpilot', targets };

    describe('indexRelationTargets', () => {
        it("finds an item by its slug and by its slugified name, and a slug wins over another item's name", () => {
            const index = indexRelationTargets([
                { name: 'Relaybox', slug: 'relaybox-cloud' },
                { name: 'Other', slug: 'relaybox' },
            ]);
            expect(index.get('relaybox-cloud')).toBe('relaybox-cloud');
            expect(index.get('relaybox')).toBe('relaybox');
            expect(index.get('other')).toBe('relaybox');
        });

        it('skips an item read without a name or slug', () => {
            const index = indexRelationTargets([{ name: undefined, slug: undefined }]);
            expect(index.size).toBe(0);
        });
    });

    describe('normalizeItemRelations', () => {
        it.each([
            ['C#', 'c-2'],
            ['c++', 'c-3'],
            ['C', 'c'],
            ['c-2', 'c-2'],
            ['メモ', 'item-1'],
        ])('points "%s" at the item with that name, whatever its slug is', (item, slug) => {
            const sameSlugNames = indexRelationTargets([
                { name: 'C', slug: 'c' },
                { name: 'C#', slug: 'c-2' },
                { name: 'C++', slug: 'c-3' },
                { name: 'メモ', slug: 'item-1' },
            ]);

            const relations = normalizeItemRelations([{ type: 'alternative_to', item }], {
                selfSlug: 'kotlin',
                targets: sameSlugNames,
            });

            expect(relations).toEqual([{ type: 'alternative_to', item: slug }]);
        });

        it('keeps a relation to an item of the Work and one to an outside product', () => {
            expect(
                normalizeItemRelations(
                    [
                        { type: 'alternative_to', item: 'relaybox' },
                        { type: 'built_on', name: 'Streamkit', url: 'https://streamkit.example' },
                    ],
                    scope,
                ),
            ).toEqual([
                { type: 'alternative_to', item: 'relaybox' },
                { type: 'built_on', name: 'Streamkit', url: 'https://streamkit.example' },
            ]);
        });

        it('reads the type as the templates do: case, spaces and hyphens', () => {
            const relations = normalizeItemRelations(
                [
                    { type: ' Alternative To ', item: 'relaybox' },
                    { type: 'integrates-with', item: 'taskloom' },
                    { type: 'Open source  alternative-to', name: 'Gridnote' },
                ],
                scope,
            );
            expect(relations.map((relation) => relation.type)).toEqual([
                'alternative_to',
                'integrates_with',
                'open_source_alternative_to',
            ]);
        });

        it('keeps only the seven types the templates name, and drops one that is not a word', () => {
            const relations = normalizeItemRelations(
                [
                    { type: 'sponsored_by', name: 'Gridnote' },
                    { type: 'similar_to', name: 'Gridnote' },
                    { type: 'alternative to!', name: 'Gridnote' },
                    { type: '_', name: 'Gridnote' },
                    { type: 'x'.repeat(49), name: 'Gridnote' },
                    { type: 42, name: 'Gridnote' },
                    { name: 'Gridnote' },
                    { type: 'competitor_of', name: 'Gridnote' },
                ],
                scope,
            );
            expect(relations).toEqual([{ type: 'competitor_of', name: 'Gridnote' }]);
        });

        it('reads a camelCase type as the snake_case one', () => {
            const relations = normalizeItemRelations(
                [
                    { type: 'alternativeTo', name: 'Gridnote' },
                    { type: 'openSourceAlternativeTo', name: 'Quillmoor' },
                ],
                scope,
            );
            expect(relations.map((relation) => relation.type)).toEqual([
                'alternative_to',
                'open_source_alternative_to',
            ]);
        });

        it('resolves an item named by its name or a loosely written slug', () => {
            const relations = normalizeItemRelations(
                [
                    { type: 'alternative_to', item: 'Relaybox Cloud' },
                    { type: 'integrates_with', item: 'TASKLOOM' },
                ],
                scope,
            );
            expect(relations).toEqual([
                { type: 'alternative_to', item: 'relaybox' },
                { type: 'integrates_with', item: 'taskloom' },
            ]);
        });

        it('points an outside name at the item of the Work that carries it, keeping the name', () => {
            expect(
                normalizeItemRelations(
                    [{ type: 'competitor_of', name: 'Taskloom', url: 'https://taskloom.example' }],
                    scope,
                ),
            ).toEqual([
                {
                    type: 'competitor_of',
                    item: 'taskloom',
                    name: 'Taskloom',
                    url: 'https://taskloom.example',
                },
            ]);
        });

        it('falls back to the name when the item is not in the Work, and drops it without a name', () => {
            const relations = normalizeItemRelations(
                [
                    { type: 'alternative_to', item: 'gridnote', name: 'Gridnote' },
                    { type: 'alternative_to', item: 'nowhere' },
                ],
                scope,
            );
            expect(relations).toEqual([{ type: 'alternative_to', name: 'Gridnote' }]);
        });

        it('drops a relation of the item to itself, by slug or by name', () => {
            expect(
                normalizeItemRelations(
                    [
                        { type: 'alternative_to', item: 'flowpilot' },
                        { type: 'fork_of', name: 'Flowpilot' },
                    ],
                    scope,
                ),
            ).toEqual([]);
        });

        it('keeps the same type and target once, and the same target under another type', () => {
            const relations = normalizeItemRelations(
                [
                    { type: 'alternative_to', item: 'relaybox' },
                    { type: 'Alternative-To', name: 'Relaybox Cloud' },
                    { type: 'alternative_to', name: 'Gridnote' },
                    { type: 'alternative_to', name: 'gridnote' },
                    { type: 'integrates_with', item: 'relaybox' },
                ],
                scope,
            );
            expect(relations).toEqual([
                { type: 'alternative_to', item: 'relaybox' },
                { type: 'alternative_to', name: 'Gridnote' },
                { type: 'integrates_with', item: 'relaybox' },
            ]);
        });

        it('keeps only an http(s) url, and only next to a name', () => {
            const relations = normalizeItemRelations(
                [
                    { type: 'built_on', name: 'Streamkit', url: 'javascript:alert(1)' },
                    { type: 'replaces', name: 'Oldbox', url: 'ftp://oldbox.example' },
                    { type: 'fork_of', name: 'Basekit', url: 'not a url' },
                    { type: 'alternative_to', item: 'relaybox', url: 'https://relaybox.example' },
                    { type: 'integrates_with', name: 'Gridnote', url: ' http://gridnote.example ' },
                ],
                scope,
            );
            expect(relations).toEqual([
                { type: 'built_on', name: 'Streamkit' },
                { type: 'replaces', name: 'Oldbox' },
                { type: 'fork_of', name: 'Basekit' },
                { type: 'alternative_to', item: 'relaybox' },
                { type: 'integrates_with', name: 'Gridnote', url: 'http://gridnote.example' },
            ]);
        });

        it('drops entries that are not a mapping, and names that are empty or too long', () => {
            const relations = normalizeItemRelations(
                [
                    null,
                    'alternative_to relaybox',
                    ['alternative_to', 'relaybox'],
                    { type: 'alternative_to', name: '   ' },
                    { type: 'alternative_to', name: 'n'.repeat(121) },
                    { type: 'alternative_to', name: '  Grid \n note ' },
                ],
                scope,
            );
            expect(relations).toEqual([{ type: 'alternative_to', name: 'Grid note' }]);
        });

        it('answers no relations for a value that is not a list', () => {
            expect(normalizeItemRelations(undefined, scope)).toEqual([]);
            expect(normalizeItemRelations({ type: 'alternative_to' }, scope)).toEqual([]);
            expect(normalizeItemRelations('alternative_to', scope)).toEqual([]);
        });

        it(`keeps at most ${MAX_ITEM_RELATIONS} relations`, () => {
            const many = Array.from({ length: MAX_ITEM_RELATIONS + 5 }, (_, index) => ({
                type: 'integrates_with',
                name: `Product ${index}`,
            }));
            const relations = normalizeItemRelations(many, scope);
            expect(relations).toHaveLength(MAX_ITEM_RELATIONS);
            expect(relations[0]).toEqual({ type: 'integrates_with', name: 'Product 0' });
        });
    });

    describe('mergeItemRelations', () => {
        it('answers no relations, and no empty list, when there are none', () => {
            expect(mergeItemRelations(undefined, undefined, scope)).toBeUndefined();
            expect(mergeItemRelations(undefined, [], scope)).toBeUndefined();
            expect(
                mergeItemRelations(undefined, [{ type: 'alternative_to' }], scope),
            ).toBeUndefined();
        });

        it('answers no relations for an empty or null list in the YAML when the run adds none', () => {
            expect(mergeItemRelations([], undefined, scope)).toBeUndefined();
            expect(
                mergeItemRelations([], [{ type: 'sponsored_by', name: 'Gridnote' }], scope),
            ).toBeUndefined();
            const nullRelations = null as unknown as ItemRelation[];
            expect(mergeItemRelations(nullRelations, undefined, scope)).toBeUndefined();
        });

        it('keeps the relations the YAML has exactly as written, even ones it would not write', () => {
            const existing = [
                { type: 'Alternative To', name: 'Gridnote', note: 'Since 2024' },
                { type: 'alternative_to', item: 'gone-item' },
            ] as unknown as ItemRelation[];
            expect(mergeItemRelations(existing, undefined, scope)).toBe(existing);
        });

        it('adds the generated relations the item does not have yet after the existing ones', () => {
            const existing: ItemRelation[] = [{ type: 'alternative_to', name: 'Gridnote' }];
            expect(
                mergeItemRelations(
                    existing,
                    [
                        { type: 'alternative_to', name: 'GRIDNOTE' },
                        { type: 'integrates_with', item: 'relaybox' },
                    ],
                    scope,
                ),
            ).toEqual([
                { type: 'alternative_to', name: 'Gridnote' },
                { type: 'integrates_with', item: 'relaybox' },
            ]);
        });

        it(`adds nothing past ${MAX_ITEM_RELATIONS}, and never drops an existing relation`, () => {
            const existing = Array.from({ length: MAX_ITEM_RELATIONS + 2 }, (_, index) => ({
                type: 'integrates_with',
                name: `Product ${index}`,
            }));
            const merged = mergeItemRelations(
                existing,
                [{ type: 'alternative_to', item: 'relaybox' }],
                scope,
            );
            expect(merged).toBe(existing);
        });

        it('leaves a YAML value that is not a list as written', () => {
            const existing = 'alternative_to relaybox' as unknown as ItemRelation[];
            expect(
                mergeItemRelations(existing, [{ type: 'alternative_to', item: 'relaybox' }], scope),
            ).toBe(existing);
        });

        it('keeps an existing relation it cannot resolve and still adds a generated one of the same type', () => {
            const existing = [{ type: 'alternative_to', item: 'gone-item' }];
            expect(
                mergeItemRelations(existing, [{ type: 'alternative_to', item: 'relaybox' }], scope),
            ).toEqual([
                { type: 'alternative_to', item: 'gone-item' },
                { type: 'alternative_to', item: 'relaybox' },
            ]);
        });
    });

    describe('withItemRelations', () => {
        const item = {
            name: 'Flowpilot',
            description: 'Moves work along.',
            source_url: 'https://flowpilot.example',
            category: 'automation',
            tags: [],
        };

        it('adds no key to an item without relations', () => {
            const out = withItemRelations(item, undefined);
            expect(out).toBe(item);
            expect(out).not.toHaveProperty('relations');
        });

        it('sets the relations on a copy of the item', () => {
            const relations = [{ type: 'alternative_to', item: 'relaybox' }];
            expect(withItemRelations(item, relations)).toEqual({ ...item, relations });
            expect(item).not.toHaveProperty('relations');
        });
    });
});
