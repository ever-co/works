import { describe, expect, it } from 'vitest';
import type { Work } from '@/lib/api/types-only';
import { workAccount } from './work-account.shared';

type AccountFields = Pick<Work, 'owner' | 'repositoryNames' | 'sourceRepository'>;

function sourceOf(related: Record<string, { owner?: string; repo: string }>) {
    return { relatedRepositories: related } as unknown as Work['sourceRepository'];
}

/** The data comes from `acme/recipes`; the README and the website are Marie's own. */
const IMPORTED: AccountFields = {
    owner: 'acme',
    sourceRepository: sourceOf({ data: { owner: 'acme', repo: 'recipes' } }),
    repositoryNames: {
        data: 'acme/recipes',
        markdown: 'marie/recipes',
        website: 'marie/recipes-website',
    },
};

describe('workAccount', () => {
    it('answers the account of the README when the data was imported from another one', () => {
        expect(workAccount(IMPORTED)).toBe('marie');
    });

    it('goes by the website when the README is recorded elsewhere too', () => {
        const work: AccountFields = {
            ...IMPORTED,
            sourceRepository: sourceOf({
                data: { owner: 'acme', repo: 'recipes' },
                work: { owner: 'acme-lists', repo: 'recipes' },
            }),
            repositoryNames: {
                data: 'acme/recipes',
                markdown: 'acme-lists/recipes',
                website: 'marie/recipes-website',
            },
        };
        expect(workAccount(work)).toBe('marie');
    });

    it('keeps the answered owner when the data is in the account of the Work', () => {
        const work: AccountFields = {
            owner: 'marie',
            sourceRepository: sourceOf({ work: { owner: 'acme', repo: 'awesome-recipes' } }),
            repositoryNames: {
                data: 'marie/recipes-data',
                markdown: 'acme/awesome-recipes',
                website: 'marie/recipes-website',
            },
        };
        expect(workAccount(work)).toBe('marie');
    });

    it('keeps the answered owner when every repository is recorded', () => {
        const everything = { owner: 'example-cloud', repo: 'marie-recipes' };
        const work: AccountFields = {
            owner: 'example-cloud',
            sourceRepository: sourceOf({ data: everything, work: everything, website: everything }),
            repositoryNames: {
                data: 'example-cloud/marie-recipes',
                markdown: 'example-cloud/marie-recipes',
                website: 'example-cloud/marie-recipes',
            },
        };
        expect(workAccount(work)).toBe('example-cloud');
    });

    it('keeps the answered owner with an API that sends no names', () => {
        expect(workAccount({ ...IMPORTED, repositoryNames: undefined })).toBe('acme');
    });

    it('takes a group in a group as the account', () => {
        const work: AccountFields = {
            ...IMPORTED,
            repositoryNames: {
                data: 'acme/recipes',
                markdown: 'marie/lists/recipes',
                website: null,
            },
        };
        expect(workAccount(work)).toBe('marie/lists');
    });
});
