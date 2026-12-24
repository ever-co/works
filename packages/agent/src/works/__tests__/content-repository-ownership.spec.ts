import type { Work } from '../../entities/work.entity';
import {
    createdContentRepositoryRecord,
    recordCreatedContentRepository,
    recordedContentRepositoryId,
    recordsCreatedContentRepository,
    type ContentRepositoryOwner,
} from '../content-repository-ownership';

/**
 * Which record proves that a Work made its data or its main repository. The keep/delete
 * decision itself is covered by `work-lifecycle.delete.spec.ts`.
 */
function work(overrides: Partial<ContentRepositoryOwner> = {}): ContentRepositoryOwner {
    return {
        storageProvider: 'user-github',
        sourceRepository: null,
        dataRepositoryFullName: 'marie/bakery-data',
        dataRepositoryId: '101',
        mainRepositoryFullName: 'marie/bakery',
        mainRepositoryId: '102',
        getRepoOwner: () => 'marie',
        getDataRepo: () => 'bakery-data',
        getMainRepo: () => 'bakery',
        ...overrides,
    };
}

describe('recordedContentRepositoryId', () => {
    it('answers the id recorded for each role', () => {
        expect(recordedContentRepositoryId(work(), 'data')).toBe('101');
        expect(recordedContentRepositoryId(work(), 'work')).toBe('102');
    });

    it('compares the name without its case, as GitHub does', () => {
        const mixedCase = work({ dataRepositoryFullName: 'Marie/Bakery-Data' });
        expect(recordedContentRepositoryId(mixedCase, 'data')).toBe('101');
    });

    it('does not use a record made for another name', () => {
        const relinked = work({ getDataRepo: () => 'recipes-data' });
        expect(recordedContentRepositoryId(relinked, 'data')).toBeNull();
    });

    it('does not take the id of a linked or imported repository for a record of making it', () => {
        const linked = work({
            dataRepositoryFullName: null,
            dataRepositoryId: null,
            sourceRepository: { owner: 'marie', repo: 'bakery-data', repositoryId: '555' },
        });
        expect(recordedContentRepositoryId(linked, 'data')).toBeNull();
    });

    it('takes the id of the one repository of Ever Works Git storage, for both roles', () => {
        const managed = work({
            storageProvider: 'ever-works-git',
            dataRepositoryFullName: null,
            dataRepositoryId: null,
            mainRepositoryFullName: null,
            mainRepositoryId: null,
            sourceRepository: { owner: 'cloud', repo: 'marie-bakery', repositoryId: '555' },
            getRepoOwner: () => 'cloud',
            getDataRepo: () => 'marie-bakery',
            getMainRepo: () => 'marie-bakery',
        });
        expect(recordedContentRepositoryId(managed, 'data')).toBe('555');
        expect(recordedContentRepositoryId(managed, 'work')).toBe('555');
    });

    it('answers nothing for a value that is no GitHub id', () => {
        expect(recordedContentRepositoryId(work({ dataRepositoryId: '  ' }), 'data')).toBeNull();
        expect(recordedContentRepositoryId(work({ dataRepositoryId: 'R_kg' }), 'data')).toBeNull();
    });
});

describe('recordsCreatedContentRepository', () => {
    it('knows a repository the Work made under another login than its owner now', () => {
        const moved = work({ dataRepositoryFullName: 'nadia/bakery-data' });

        expect(recordsCreatedContentRepository(moved, 'data', 'Nadia/Bakery-Data')).toBe(true);
    });

    it('does not take a name recorded without an id', () => {
        const withoutId = work({
            dataRepositoryFullName: 'nadia/bakery-data',
            dataRepositoryId: null,
        });

        expect(recordsCreatedContentRepository(withoutId, 'data', 'nadia/bakery-data')).toBe(false);
    });

    it('does not take the record of the other role', () => {
        expect(recordsCreatedContentRepository(work(), 'data', 'marie/bakery')).toBe(false);
        expect(recordsCreatedContentRepository(work(), 'work', 'marie/bakery')).toBe(true);
    });
});

describe('recording a repository a create call answered', () => {
    const made = { id: '4242', owner: 'marie', name: 'bakery-data' };

    it('records nothing for a repository that already existed: it comes without an id', () => {
        expect(createdContentRepositoryRecord('data', { ...made, id: undefined })).toBeNull();
    });

    it('stores the record and keeps it on the Work in memory', async () => {
        const entity = { id: 'w-1' } as Work;
        const store = jest.fn().mockResolvedValue(undefined);
        const warn = jest.fn();

        await recordCreatedContentRepository({
            work: entity,
            role: 'data',
            repository: made,
            store,
            warn,
        });

        const record = {
            dataRepositoryFullName: 'marie/bakery-data',
            dataRepositoryId: '4242',
        };
        expect(store).toHaveBeenCalledWith(record);
        expect(entity).toMatchObject(record);
        expect(warn).not.toHaveBeenCalled();
    });

    it('lets the run go on when the record cannot be stored', async () => {
        const warn = jest.fn();

        await recordCreatedContentRepository({
            work: { id: 'w-1' } as Work,
            role: 'work',
            repository: made,
            store: jest.fn().mockRejectedValue(new Error('no such column')),
            warn,
        });

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('marie/bakery-data'));
    });
});
