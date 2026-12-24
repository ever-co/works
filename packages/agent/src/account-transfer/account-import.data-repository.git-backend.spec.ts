import * as fs from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Logger } from '@nestjs/common';
import type { CreateRepoOptions, GitRepository } from '@ever-works/plugin';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../facades/git.facade';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
    type Coordinates,
} from '../generators/website-generator/__tests__/website-update.git-backend.fixture';
import { AccountImportService } from './account-import.service';
import type { ExportedWork, ImportResult } from './types';

/** The private step of the import that writes a Work's content into its data repository. */
interface RepoDataImport {
    importWorkRepoData(
        work: unknown,
        exported: ExportedWork,
        user: unknown,
        result: ImportResult,
        target: { mayCreateRepository: boolean; importedFromOwner: string | null },
    ): Promise<void>;
}

const NEW_LOGIN = 'nadia';
const OLD_DATA: Coordinates = { owner: 'nadia-old', repo: 'atlases-data' };
const NEW_DATA: Coordinates = { owner: NEW_LOGIN, repo: 'atlases-data' };

/**
 * Nadia imports her account file into a new account. The real `GitFacadeService` and
 * `GitOperations` run against bare repositories served by `git http-backend`; only the
 * provider's REST answers (does a repository exist, create one under the token's login) are
 * stubbed, over the same folders.
 */
(hasGit ? describe : describe.skip)("An account import into a new account's Git login", () => {
    let root: string;
    let remotes: BareRemotes;
    let server: Server;
    let workRepository: { update: jest.Mock; countByUserAndSlug: jest.Mock };
    let work: Record<string, unknown> & { owner: string };

    const user = { id: 'user-2', username: NEW_LOGIN, email: 'nadia@example.com' };
    const exported = {
        slug: 'atlases',
        gitProvider: 'github',
        items: [
            {
                name: 'Atlas',
                slug: 'atlas',
                description: 'Maps of every country',
                source_url: 'https://example.com/atlas',
                category: 'maps',
                tags: [],
                markdown: '# Atlas\n',
            },
        ],
    } as unknown as ExportedWork;

    jest.setTimeout(60_000);

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ew-import-data-repo-'));
        remotes = new BareRemotes(root);
        await fs.mkdir(remotes.gitRoot, { recursive: true });
        server = await serveGitHttpBackend(remotes.gitRoot);
        workRepository = {
            update: jest.fn().mockResolvedValue(undefined),
            countByUserAndSlug: jest.fn().mockResolvedValue(1),
        };
        work = { id: 'work-1', slug: 'atlases', userId: 'user-2', owner: OLD_DATA.owner };
        work.getRepoOwner = () => work.owner;
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    async function exists(repository: Coordinates): Promise<boolean> {
        try {
            await fs.access(remotes.dir(repository));
            return true;
        } catch {
            return false;
        }
    }

    function makeFacade(): GitFacadeService {
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const provider = new GitOperations(
            () => ({ username: 'x-access-token', password: 'token' }),
            (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
            { baseDir: path.join(root, 'work') },
        );
        const facade = new GitFacadeService(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
        Object.assign(facade, {
            resolvePluginAndToken: async () => ({ plugin: provider, token: 'token' }),
            getPlugin: async () => provider,
            repositoryExists: async (owner: string, repo: string) => exists({ owner, repo }),
            createRepository: async (options: CreateRepoOptions): Promise<GitRepository> => {
                const repository = { owner: NEW_LOGIN, repo: options.name };
                const answer = {
                    owner: NEW_LOGIN,
                    name: options.name,
                    fullName: `${NEW_LOGIN}/${options.name}`,
                    defaultBranch: 'main',
                    isPrivate: true,
                    url: `${baseUrl}/${NEW_LOGIN}/${options.name}`,
                    cloneUrl: `${baseUrl}/${NEW_LOGIN}/${options.name}.git`,
                };
                if (await exists(repository)) {
                    return answer;
                }
                await remotes.create(repository);
                return { ...answer, id: '7001' };
            },
        });
        return facade;
    }

    async function importContent(): Promise<ImportResult> {
        const unused = {} as never;
        const importer = new AccountImportService(
            unused,
            workRepository as never,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            makeFacade() as never,
            unused,
        ) as unknown as RepoDataImport;
        const { logger } = importer as unknown as { logger: Logger };
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        const result = { warnings: [], errors: [] } as unknown as ImportResult;
        await importer.importWorkRepoData(work, exported, user, result, {
            mayCreateRepository: true,
            importedFromOwner: null,
        });
        return result;
    }

    /** A file as the one branch of `repository` holds it after the push. */
    function readPushed(repository: Coordinates, file: string): string {
        const [branch] = remotes.branches(repository);
        return runGit(['show', `${branch}:${file}`], remotes.dir(repository));
    }

    it('creates the data repository the old login had and pushes the content into it', async () => {
        const result = await importContent();

        expect(result.warnings).toEqual([]);
        expect(result.createdRepositories).toEqual(['nadia/atlases-data']);
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.yml')).toContain('name: Atlas');
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.md')).toBe('# Atlas');
        expect(workRepository.update).toHaveBeenCalledWith('work-1', { owner: NEW_LOGIN });
        expect(await exists(OLD_DATA)).toBe(false);
    });

    it('creates the missing data repository under the login the file already names', async () => {
        work.owner = NEW_LOGIN;

        const result = await importContent();

        expect(result.warnings).toEqual([]);
        expect(result.createdRepositories).toEqual(['nadia/atlases-data']);
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.yml')).toContain('name: Atlas');
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.md')).toBe('# Atlas');
    });

    it('leaves a repository of that name that already exists under the new login as it was', async () => {
        await remotes.create(NEW_DATA);
        const before = remotes.commitFiles(NEW_DATA, 'main', { 'README.md': 'Her own notes\n' });

        const result = await importContent();

        expect(remotes.tip(NEW_DATA, 'main')).toBe(before);
        expect(result.createdRepositories).toBeUndefined();
        expect(result.worksWithoutContent).toEqual(['atlases']);
        expect(workRepository.update).not.toHaveBeenCalled();
    });

    it('writes into the repository the Work already has, as before', async () => {
        work.owner = NEW_LOGIN;
        await remotes.create(NEW_DATA);
        remotes.commitFiles(NEW_DATA, 'main', { 'README.md': 'Atlases data\n' });

        const result = await importContent();

        expect(result.warnings).toEqual([]);
        expect(result.createdRepositories).toBeUndefined();
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.yml')).toContain('name: Atlas');
        expect(readPushed(NEW_DATA, 'README.md')).toBe('Atlases data');
        expect(workRepository.update).not.toHaveBeenCalled();
    });

    /** The next push from the import fails once, as a dropped connection makes it. */
    function failNextPush(): void {
        jest.spyOn(GitFacadeService.prototype, 'push').mockRejectedValueOnce(
            new Error('HTTP Error: 502 Bad Gateway'),
        );
    }

    it('pushes on the next import the content whose push failed into the repository it created', async () => {
        failNextPush();
        const failed = await importContent();
        expect(failed.worksWithoutContent).toEqual(['atlases']);

        const result = await importContent();

        expect(result.warnings).toEqual([]);
        expect(result.worksWithoutContent).toBeUndefined();
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.yml')).toContain('name: Atlas');
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.md')).toBe('# Atlas');
    });

    it('pushes on the next import the content whose push failed into the repository the Work has', async () => {
        work.owner = NEW_LOGIN;
        await remotes.create(NEW_DATA);
        remotes.commitFiles(NEW_DATA, 'main', { 'README.md': 'Atlases data\n' });
        failNextPush();
        const failed = await importContent();
        expect(failed.worksWithoutContent).toEqual(['atlases']);

        const result = await importContent();

        expect(result.warnings).toEqual([]);
        expect(result.worksWithoutContent).toBeUndefined();
        expect(readPushed(NEW_DATA, 'data/atlas/atlas.yml')).toContain('name: Atlas');
        expect(readPushed(NEW_DATA, 'README.md')).toBe('Atlases data');
    });
});
