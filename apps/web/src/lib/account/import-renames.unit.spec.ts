import { describe, expect, it } from 'vitest';
import type { AccountExportPayload, ImportPreview } from '@/lib/api/account-transfer.types';
import { TYPED_WORK_SLUG_MAX_LENGTH } from '@/lib/works/work-slug.shared';
import {
    blocksImport,
    proposedRename,
    renameStatuses,
    resolutionsToSend,
    slugsCreatedAsIs,
    type SlugAnswer,
} from './import-renames';

const NONE: ReadonlySet<string> = new Set();
const FREE: SlugAnswer = { kind: 'free' };

function statusOf(name: string, createdAsIs = NONE, answers = new Map<string, SlugAnswer>()) {
    return renameStatuses(new Map([['recipes', name]]), createdAsIs, answers).get('recipes');
}

describe('the slugs a file brings along', () => {
    it('leaves out the slugs that are in use, which the import does not create', () => {
        const preview = { conflicts: [{ slug: 'recipes' }] } as unknown as ImportPreview;
        const works = [{ slug: 'recipes' }, { slug: 'soups' }];
        const payload = { data: { works } } as unknown as AccountExportPayload;

        expect([...slugsCreatedAsIs(preview, payload)]).toEqual(['soups']);
    });

    it('reads them from the preview of a pull, and passes over an entry without a slug', () => {
        const repositoriesToCreate = [{ slug: 'soups' }, {}];
        const preview = { conflicts: [], repositoriesToCreate } as unknown as ImportPreview;

        expect([...slugsCreatedAsIs(preview, null)]).toEqual(['soups']);
    });
});

describe('the new slug of an imported Work', () => {
    it('proposes a name that fits the longest slug a Work can have', () => {
        expect(proposedRename('recipes')).toBe('recipes-imported');
        expect(proposedRename('a'.repeat(92))).toHaveLength(92);
        expect(proposedRename('a'.repeat(92))).toMatch(/-imported$/);
    });

    it('refuses a name that is longer than the longest slug of a Work', () => {
        const longest = 'a'.repeat(TYPED_WORK_SLUG_MAX_LENGTH);

        expect(statusOf(longest)?.kind).toBe('checking');
        expect(statusOf(`${longest}a`)?.kind).toBe('tooLong');
    });

    it('checks the name as it will be saved', () => {
        const answers = new Map([['my-recipes', FREE]]);

        expect(statusOf('My Recipes!', NONE, answers)).toEqual({
            kind: 'free',
            slug: 'my-recipes',
        });
        expect(statusOf('Other', NONE, answers)).toEqual({ kind: 'checking', slug: 'other' });
    });

    it('refuses the slug of another Work of the same file, even when the account has it free', () => {
        const answers = new Map([['soups', FREE]]);

        expect(statusOf('soups', new Set(['soups']), answers)?.kind).toBe('repeated');
    });

    it('refuses the same new slug for two Works', () => {
        const names = new Map([
            ['recipes', 'food'],
            ['cakes', 'Food'],
        ]);
        const statuses = renameStatuses(names, NONE, new Map([['food', FREE]]));

        expect([...statuses.values()].map(({ kind }) => kind)).toEqual(['repeated', 'repeated']);
    });

    it('waits for a usable name, but not for a server that does not answer', () => {
        expect(blocksImport({ kind: 'empty' })).toBe(true);
        expect(blocksImport({ kind: 'taken', slug: 'food' })).toBe(true);
        expect(blocksImport({ kind: 'checking', slug: 'food' })).toBe(true);
        expect(blocksImport({ kind: 'free', slug: 'food' })).toBe(false);
        expect(blocksImport({ kind: 'unknown', slug: 'food' })).toBe(false);
    });

    it('sends the chosen slug with a renamed Work only', () => {
        const names = new Map([['recipes', 'My Recipes']]);

        expect(
            resolutionsToSend(
                [
                    { slug: 'recipes', strategy: 'rename' },
                    { slug: 'soups', strategy: 'skip' },
                ],
                names,
            ),
        ).toEqual([
            { slug: 'recipes', strategy: 'rename', newSlug: 'my-recipes' },
            { slug: 'soups', strategy: 'skip' },
        ]);
    });
});
