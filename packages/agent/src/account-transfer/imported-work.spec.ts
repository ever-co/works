import { awaitsImportedContent, fileOwnerOf, hasRepositoryContent } from './imported-work';
import type { ExportedWork } from './types';

describe('fileOwnerOf', () => {
    it('takes the owner in the file, else the user name', () => {
        expect(fileOwnerOf({ owner: 'nadia-old' }, 'nadia')).toBe('nadia-old');
        expect(fileOwnerOf({ owner: undefined }, 'nadia')).toBe('nadia');
    });
});

describe('hasRepositoryContent', () => {
    it.each([
        ['items', { items: [{ slug: 'soup' }] }],
        ['comparisons', { comparisons: [{ slug: 'a-vs-b' }] }],
        ['a site config', { siteConfig: { title: 'Recipes' } }],
        ['a markdown footer', { markdownTemplate: { header: '', footer: 'Bye' } }],
    ])('answers yes for %s', (_case, dir) => {
        expect(hasRepositoryContent(dir as unknown as ExportedWork)).toBe(true);
    });

    it('answers no for empty parts', () => {
        const empty = { items: [], comparisons: [], siteConfig: {}, markdownTemplate: {} };
        expect(hasRepositoryContent(empty as unknown as ExportedWork)).toBe(false);
    });
});

describe('awaitsImportedContent', () => {
    const waiting = { owner: 'nadia-old' };

    it('answers yes for a Work an import made and did not move', () => {
        expect(awaitsImportedContent(waiting, 'nadia-old')).toBe(true);
    });

    it.each([
        ['a Work no import made', waiting, null],
        ['a Work the import moved', { owner: 'nadia' }, 'nadia-old'],
        [
            'a Work that records a data repository',
            { ...waiting, dataRepositoryFullName: 'x/y' },
            'nadia-old',
        ],
        [
            'a Work linked to a data repository of another name',
            {
                ...waiting,
                sourceRepository: { relatedRepositories: { data: { repo: 'recipes-content' } } },
            },
            'nadia-old',
        ],
        [
            'a Work that was generated',
            { ...waiting, generateStatus: { status: 'done' } },
            'nadia-old',
        ],
    ])('answers no for %s', (_case, work, importedFromOwner) => {
        expect(awaitsImportedContent(work, importedFromOwner)).toBe(false);
    });
});
