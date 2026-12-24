import { ImportIdentities, type ImportExistingItem } from './item-import-identity';
import type { ImportDuplicateStrategy, ImportRowData } from './item-import-export.types';

const ATLAS = { slug: 'atlas', name: 'Atlas', source_url: 'https://atlas.example.com' };
const EXCEL = { slug: 'excel', name: 'Excel', source_url: 'https://excel.example.com' };
const WORD = { slug: 'word', name: 'Word', source_url: 'https://word.example.com' };
const OFFICE = 'https://office.example.com';

function row(name: string, sourceUrl: string, slug?: string): ImportRowData {
    return { name, description: 'd', source_url: sourceUrl, slug };
}

function identify(
    existing: ImportExistingItem[],
    rows: ImportRowData[],
    strategy?: ImportDuplicateStrategy,
) {
    const identities = new ImportIdentities(existing, rows, strategy);
    return rows.map((entry) => identities.identify(entry));
}

describe('ImportIdentities', () => {
    it('knows an item by its slug, also with a new name and a new source URL', () => {
        const [identity] = identify([ATLAS], [row('Atlas 2', 'https://new.example.com', 'atlas')]);

        expect(identity).toEqual({ slug: 'atlas', duplicate: { slug: 'atlas' } });
    });

    it('knows an item by its source URL, also with a new name', () => {
        const [identity] = identify([ATLAS], [row('Atlas Maps', ATLAS.source_url)]);

        expect(identity).toEqual({
            slug: 'atlas',
            duplicate: { slug: 'atlas', source_url: ATLAS.source_url },
        });
    });

    it('knows an item by its name when only the source URL is new', () => {
        const [identity] = identify([ATLAS], [row(' atlas ', 'https://new.example.com')]);

        expect(identity).toEqual({ slug: 'atlas', duplicate: { slug: 'atlas' } });
    });

    it('gives another name its own slug', () => {
        const existing = [{ slug: 'c', name: 'C', source_url: 'https://c.example.com' }];
        const identities = identify(existing, [
            row('C++', 'https://cpp.example.com'),
            row('C#', 'https://csharp.example.com'),
        ]);

        expect(identities).toEqual([{ slug: 'c-2' }, { slug: 'c-3' }]);
    });

    it('leaves an item to the row with its own source URL', () => {
        const identities = identify(
            [ATLAS],
            [row('Atlas', 'https://other.example.com'), row('Atlas', ATLAS.source_url)],
        );

        expect(identities).toEqual([
            { slug: 'atlas-2' },
            { slug: 'atlas', duplicate: { slug: 'atlas', source_url: ATLAS.source_url } },
        ]);
    });

    it('takes the item with the same name when several share the source URL', () => {
        const atlasPro = { ...ATLAS, slug: 'atlas-pro', name: 'Atlas Pro' };
        const identities = identify(
            [ATLAS, atlasPro],
            [row('Atlas', ATLAS.source_url), row('Atlas Pro', ATLAS.source_url)],
        );

        expect(identities.map(({ slug }) => slug)).toEqual(['atlas', 'atlas-pro']);
    });

    it('keeps a slug free for the row of the file that asks for it', () => {
        const identities = identify(
            [],
            [
                row('My Tool', 'https://a.example.com'),
                row('Other', 'https://b.example.com', 'my-tool'),
            ],
        );

        expect(identities).toEqual([{ slug: 'my-tool-2' }, { slug: 'my-tool' }]);
    });

    it('sees two rows with one source URL or one slug as one item', () => {
        const identities = identify(
            [],
            [
                row('New', 'https://new.example.com'),
                row('New again', 'https://new.example.com'),
                row('First', 'https://first.example.com', 'shared'),
                row('Second', 'https://second.example.com', 'shared'),
            ],
        );

        expect(identities).toEqual([
            { slug: 'new' },
            { slug: 'new', duplicate: { slug: 'new', source_url: 'https://new.example.com' } },
            { slug: 'shared' },
            { slug: 'shared', duplicate: { slug: 'shared' } },
        ]);
    });

    it('goes by the name when the source URL is the one of another item', () => {
        const [identity] = identify([EXCEL, WORD], [row('Excel', WORD.source_url)]);

        expect(identity).toEqual({ slug: 'excel', duplicate: { slug: 'excel' } });
    });

    describe('with the update strategy', () => {
        const placesOf = (existing: ImportExistingItem[], rows: ImportRowData[]) =>
            identify(existing, rows, 'update').map(({ slug, duplicate, isRepeat }) => {
                if (isRepeat) {
                    return `repeat ${slug}`;
                }
                return duplicate ? `update ${slug}` : `create ${slug}`;
            });

        it.each([
            [
                'two items that get one source URL',
                [row('Excel', OFFICE), row('Word', OFFICE)],
                ['update excel', 'update word'],
            ],
            [
                'two items that swap their source URLs',
                [row('Excel', WORD.source_url), row('Word', EXCEL.source_url)],
                ['update excel', 'update word'],
            ],
            [
                'an item that moves and a new one at its old source URL',
                [row('Excel', OFFICE), row('Slides', EXCEL.source_url)],
                ['update excel', 'create slides'],
            ],
            [
                'the same with the new one first',
                [row('Slides', EXCEL.source_url), row('Excel', OFFICE)],
                ['create slides', 'update excel'],
            ],
            [
                'a new name at the source URL of an item',
                [row('Excel 365', EXCEL.source_url)],
                ['update excel'],
            ],
            [
                'new items that share a source URL',
                [row('Forms', OFFICE), row('Slides', OFFICE), row('Teams', OFFICE)],
                ['create forms', 'create slides', 'create teams'],
            ],
            [
                'one item twice',
                [row('Excel', EXCEL.source_url), row(' excel', EXCEL.source_url)],
                ['update excel', 'repeat excel'],
            ],
            [
                'one slug for two names',
                [row('Excel', OFFICE, 'excel'), row('Slides', 'https://s.example.com', 'excel')],
                ['update excel', 'create excel-2'],
            ],
        ])('%s', (_case, rows, places) => {
            expect(placesOf([EXCEL, WORD], rows)).toEqual(places);
        });
    });

    it('gives names without Latin letters a slug each, the same one every time', () => {
        const rows = [
            row('メモ', 'https://a.example.com'),
            row('地図', 'https://b.example.com'),
            row('Новые заметки', 'https://c.example.com'),
        ];
        const slugs = identify([], rows).map(({ slug }) => slug);

        expect(new Set(slugs).size).toBe(3);
        for (const slug of slugs) {
            expect(slug).toMatch(/^item-[0-9a-f]{10}$/);
        }
        expect(identify([], rows).map(({ slug }) => slug)).toEqual(slugs);
    });
});
