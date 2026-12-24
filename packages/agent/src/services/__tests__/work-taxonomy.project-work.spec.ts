import { BadRequestException } from '@nestjs/common';
import { DataGeneratorService } from '../../generators/data-generator/data-generator.service';
import { WorkTaxonomyService } from '../work-taxonomy.service';

/**
 * A Project Work has no repository: a change of its categories, tags or collections is refused
 * before anything is cloned, committed or pushed, as when the change read the lists first. The
 * real data service runs here, only its git facade is a double.
 */
describe('WorkTaxonomyService, a change of a Work without a repository', () => {
    const projectWork = {
        id: 'work-1',
        slug: 'field-notes',
        name: 'Field Notes',
        kind: 'project',
        user: { id: 'owner-1' },
        gitProvider: 'github',
        getDataRepo: () => 'field-notes-data',
        getRepoOwner: () => 'acme',
        resolveCommitter: () => ({ name: 'Paula', email: 'paula@example.com' }),
    };

    function makeGitFacade() {
        return {
            cloneOrPull: jest.fn().mockResolvedValue('/tmp/field-notes-data'),
            repositoryExists: jest.fn().mockResolvedValue(true),
            addAll: jest.fn().mockResolvedValue(undefined),
            commit: jest.fn().mockResolvedValue('sha-1'),
            push: jest.fn().mockResolvedValue(undefined),
            resolveRef: jest.fn().mockResolvedValue('sha-0'),
            getCurrentBranch: jest.fn().mockResolvedValue('main'),
        };
    }

    function makeService(gitFacade: ReturnType<typeof makeGitFacade>) {
        const dataGenerator = new DataGeneratorService(
            gitFacade as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
        const ownershipService = {
            ensureCanEdit: jest.fn().mockResolvedValue({ work: projectWork }),
        };
        const userRepository = { findById: jest.fn().mockResolvedValue({ id: 'user-1' }) };
        const historyRepository = { createEntry: jest.fn().mockResolvedValue(undefined) };
        return new WorkTaxonomyService(
            dataGenerator,
            ownershipService as never,
            userRepository as never,
            historyRepository as never,
        );
    }

    const CHANGES: Array<{
        change: string;
        apply: (service: WorkTaxonomyService) => Promise<unknown>;
    }> = [
        {
            change: 'creation of a category',
            apply: (service) => service.createCategory('work-1', { name: 'Maps' }, 'user-1'),
        },
        {
            change: 'update of a tag',
            apply: (service) => service.updateTag('work-1', 'coasts', { name: 'Shores' }, 'user-1'),
        },
        {
            change: 'removal of a collection',
            apply: (service) => service.deleteCollection('work-1', 'atlases', 'user-1'),
        },
    ];

    it.each(CHANGES)('refuses the $change before any git step', async ({ apply }) => {
        const gitFacade = makeGitFacade();

        const refusal = apply(makeService(gitFacade));

        await expect(refusal).rejects.toBeInstanceOf(BadRequestException);
        await expect(refusal).rejects.toThrow('has no repository');
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        expect(gitFacade.commit).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });
});
