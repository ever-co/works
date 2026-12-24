jest.mock('../../utils/fresh-repository-clone.utils', () => ({
    cloneFreshRepository: jest.fn().mockRejectedValue(new Error('stop here')),
}));

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { User } from '../../entities/user.entity';
import type { Work } from '../../entities/work.entity';
import { GenerationMethod } from '../../items-generator/dto';
import { cloneFreshRepository } from '../../utils/fresh-repository-clone.utils';
import { DataGeneratorService } from './data-generator.service';

/**
 * The Work delete removes a data repository only with the record that this Work made it, so both
 * create calls write it, right after GitHub answers. The clone that follows fails here: the
 * record does not wait for the rest of the run.
 */
describe('DataGeneratorService records the data repository it made', () => {
    const user = { id: 'user-1' } as User;
    const FOUND = { owner: 'acme', name: 'kiln-data', fullName: 'acme/kiln-data' };
    const MADE = { ...FOUND, id: '4242' };
    const RECORD = { dataRepositoryFullName: 'acme/kiln-data', dataRepositoryId: '4242' };

    let repoDir: string;
    let updateWork: jest.Mock;

    function makeService(createdRepository: object): DataGeneratorService {
        const gitFacade = {
            createRepository: jest.fn().mockResolvedValue(createdRepository),
            cloneOrPull: jest.fn().mockResolvedValue(repoDir),
            repositoryExists: jest.fn().mockResolvedValue(false),
        };
        const item = { name: 'Plate', description: 'A plate.', slug: 'plate', category: 'plates' };
        const pipeline = {
            execute: jest.fn().mockResolvedValue({
                success: true,
                outputs: { items: [item], categories: [], tags: [], collections: [], brands: [] },
                duration: 1,
                stepsCompleted: 1,
                totalSteps: 1,
            }),
        };
        const service = new DataGeneratorService(
            gitFacade as never,
            pipeline as never,
            { updateWork } as never,
            {} as never,
            {} as never,
        );
        const { logger } = service as unknown as { logger: { error: () => void } };
        jest.spyOn(logger, 'error').mockImplementation(() => undefined);
        return service;
    }

    function makeWork(): Work {
        return {
            id: 'work-1',
            name: 'Kiln',
            slug: 'kiln',
            kind: 'directory',
            user: { id: 'owner-1' },
            gitProvider: 'github',
            organization: null,
            getDataRepo: () => 'kiln-data',
            getMainRepo: () => 'kiln',
            getRepoOwner: () => 'acme',
            resolveCommitter: () => ({ name: 'Test User', email: 'test@example.com' }),
        } as unknown as Work;
    }

    async function generate(createdRepository: object): Promise<void> {
        await makeService(createdRepository).initialize(makeWork(), user, {
            name: 'Kiln',
            prompt: 'Handmade stoneware',
            generation_method: GenerationMethod.CREATE_UPDATE,
            pluginConfig: { generate_category_icons: false },
        } as never);
    }

    async function importData(createdRepository: object): Promise<void> {
        await makeService(createdRepository).initializeWithImportedData(makeWork(), user, {
            items: [],
            categories: [],
            tags: [],
        });
    }

    beforeEach(async () => {
        updateWork = jest.fn().mockResolvedValue(undefined);
        repoDir = await mkdtemp(path.join(tmpdir(), 'repository-record-'));
        await writeFile(path.join(repoDir, 'categories.yml'), '[]\n', 'utf-8');
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await rm(repoDir, { recursive: true, force: true });
    });

    it.each([
        ['a generation', generate],
        ['an import', importData],
    ])('%s stores the id of the repository it made', async (_label, run) => {
        await run(MADE).catch(() => undefined);
        expect(updateWork).toHaveBeenCalledWith('work-1', RECORD);
    });

    it.each([
        ['a generation', generate],
        ['an import', importData],
    ])(
        '%s clones the repository it made on the default branch the host answered',
        async (_label, run) => {
            await run({ ...MADE, defaultBranch: 'trunk' }).catch(() => undefined);

            expect(cloneFreshRepository).toHaveBeenLastCalledWith(
                expect.anything(),
                expect.objectContaining({ owner: 'acme', repo: 'kiln-data', branch: 'trunk' }),
                expect.anything(),
            );
        },
    );

    it.each([
        ['a generation', generate],
        ['an import', importData],
    ])('%s stores nothing for a repository that was there before', async (_label, run) => {
        await run(FOUND).catch(() => undefined);
        expect(updateWork).not.toHaveBeenCalledWith('work-1', RECORD);
    });
});
