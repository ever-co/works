jest.mock('../../utils/fresh-repository-clone.utils', () => ({
    cloneFreshRepository: jest.fn().mockRejectedValue(new Error('stop after the repository')),
}));

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { GitRepository } from '@ever-works/plugin';
import type { User } from '../../entities/user.entity';
import type { Work } from '../../entities/work.entity';
import { GenerationMethod } from '../../items-generator/dto';
import { DataGeneratorService } from './data-generator.service';

type Repository = Pick<GitRepository, 'id' | 'owner' | 'name' | 'fullName' | 'movedFrom'>;

const NEW_REPOSITORY_ID = '4242';

/** Answers as GitHub does: an old name leads to the repository it was renamed or moved to. */
class GitHubStandIn {
    readonly made: string[] = [];
    private readonly currentNames = new Map<string, string>();

    add(fullName: string): void {
        this.currentNames.set(fullName, fullName);
    }

    rename(from: string, to: string): void {
        this.currentNames.set(from, to);
        this.currentNames.set(to, to);
    }

    readonly getRepositoryIdentity = jest.fn(async (owner: string, name: string) => {
        const fullName = this.currentNames.get(`${owner}/${name}`);
        if (!fullName) return null;
        return { id: '7', fullName };
    });

    readonly createRepository = jest.fn(async (options: { name: string }): Promise<Repository> => {
        const asked = `marie/${options.name}`;
        const existing = this.currentNames.get(asked);
        if (existing) {
            const [owner, name] = existing.split('/');
            const found: Repository = { owner, name, fullName: existing };
            if (existing === asked) return found;
            return { ...found, movedFrom: asked };
        }
        this.made.push(asked);
        this.add(asked);
        return { id: NEW_REPOSITORY_ID, owner: 'marie', name: options.name, fullName: asked };
    });
}

describe('DataGeneratorService asks for the data repository before the paid work', () => {
    const user = { id: 'user-1' } as User;
    const RENAMED =
        'The data repository is now called marie/my-data. Rename it back to bakery-data, then run it again.';

    let repoDir: string;
    let gitHub: GitHubStandIn;
    let paidCalls: jest.Mock;
    let service: DataGeneratorService;

    function makeWork(kind = 'directory'): Work {
        return {
            id: 'work-1',
            name: 'Bakery',
            slug: 'bakery',
            kind,
            user: { id: 'owner-1' },
            gitProvider: 'github',
            organization: null,
            getDataRepo: () => 'bakery-data',
            getMainRepo: () => 'bakery',
            getRepoOwner: () => 'marie',
            resolveCommitter: () => ({ name: 'Test User', email: 'test@example.com' }),
        } as unknown as Work;
    }

    function generate(kind?: string, tryResume = false) {
        const request = {
            name: 'Bakery',
            prompt: 'Bread of the region',
            generation_method: GenerationMethod.CREATE_UPDATE,
            pluginConfig: { generate_category_icons: false },
        };
        return service.initialize(makeWork(kind), user, request as never, { tryResume });
    }

    beforeEach(async () => {
        repoDir = await mkdtemp(path.join(tmpdir(), 'renamed-repository-'));
        await writeFile(path.join(repoDir, 'categories.yml'), '[]\n', 'utf-8');

        gitHub = new GitHubStandIn();
        const item = { name: 'Rye', description: 'A loaf.', slug: 'rye', category: 'bread' };
        paidCalls = jest.fn().mockResolvedValue({
            success: true,
            outputs: { items: [item], categories: [], tags: [], collections: [], brands: [] },
            duration: 1,
            stepsCompleted: 1,
            totalSteps: 1,
        });
        const gitFacade = {
            createRepository: gitHub.createRepository,
            getRepositoryIdentity: gitHub.getRepositoryIdentity,
            cloneOrPull: jest.fn().mockResolvedValue(repoDir),
            repositoryExists: jest.fn().mockResolvedValue(true),
        };
        service = new DataGeneratorService(
            gitFacade as never,
            { execute: paidCalls, resumeOrExecute: paidCalls } as never,
            { updateWork: jest.fn().mockResolvedValue(undefined) } as never,
            {} as never,
            {} as never,
            undefined,
            { generate: paidCalls } as never,
        );
        const { logger } = service as unknown as { logger: Record<'error' | 'warn', () => void> };
        jest.spyOn(logger, 'error').mockImplementation(() => undefined);
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        await rm(repoDir, { recursive: true, force: true });
    });

    it.each([
        ['a generation of a directory', 'directory', false],
        ['a scheduled run, which may resume', 'directory', true],
        ['a landing page', 'landing-page', false],
    ])('stops %s before the paid work when it was renamed', async (_label, kind, tryResume) => {
        gitHub.add('marie/bakery-data');
        gitHub.rename('marie/bakery-data', 'marie/my-data');

        const result = await generate(kind, tryResume).catch((error: Error) => error);

        expect(paidCalls).toHaveBeenCalledTimes(0);
        expect(result).toMatchObject({
            success: false,
            error: { code: 'DATA_REPO_FAILED', message: RENAMED, cause: new Error(RENAMED) },
        });
        expect(gitHub.createRepository).not.toHaveBeenCalled();
        expect(gitHub.made).toEqual([]);
    });

    it('stops before the paid work when it was moved to another owner', async () => {
        gitHub.rename('marie/bakery-data', 'bakery-team/bakery-data');

        const result = await generate().catch((error: Error) => error);

        expect(paidCalls).toHaveBeenCalledTimes(0);
        expect(result).toMatchObject({
            success: false,
            error: {
                message:
                    'The data repository is now at bakery-team/bakery-data. ' +
                    'Move it back to marie/bakery-data, then run it again.',
            },
        });
    });

    it('asks once more and then runs as before when the name is unchanged', async () => {
        gitHub.add('marie/bakery-data');

        await generate();

        expect(gitHub.getRepositoryIdentity).toHaveBeenCalledTimes(1);
        expect(gitHub.getRepositoryIdentity).toHaveBeenCalledWith('marie', 'bakery-data', {
            userId: 'owner-1',
            providerId: 'github',
            workId: 'work-1',
        });
        expect(paidCalls).toHaveBeenCalledTimes(1);
        expect(gitHub.createRepository).toHaveBeenCalledTimes(1);
        expect(gitHub.made).toEqual([]);
    });

    it('still makes the repository of a first run', async () => {
        await generate();

        expect(paidCalls).toHaveBeenCalledTimes(1);
        expect(gitHub.made).toEqual(['marie/bakery-data']);
    });

    it('runs as before when the question gets no answer', async () => {
        gitHub.add('marie/bakery-data');
        gitHub.getRepositoryIdentity.mockRejectedValueOnce(new Error('socket hang up'));

        await generate();

        expect(paidCalls).toHaveBeenCalledTimes(1);
        expect(gitHub.createRepository).toHaveBeenCalledTimes(1);
    });

    it('names the new name to an import too, and makes no second repository', async () => {
        gitHub.rename('marie/bakery-data', 'marie/my-data');

        const result = await service.initializeWithImportedData(makeWork(), user, {
            items: [],
            categories: [],
            tags: [],
        });

        expect(result).toMatchObject({ success: false, error: { message: RENAMED } });
        expect(gitHub.made).toEqual([]);
    });
});
