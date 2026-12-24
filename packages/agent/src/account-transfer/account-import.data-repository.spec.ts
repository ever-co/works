import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Logger } from '@nestjs/common';
import { NoGitCredentialsError } from '../facades/git.facade';
import { AccountImportService } from './account-import.service';
import type { ExportedWork, ImportResult } from './types';

/** The private step of the import that writes a Work's content into its data repository. */
interface RepoDataImport {
    importWorkRepoData(
        work: unknown,
        exported: ExportedWork,
        user: unknown,
        result: ImportResult,
        isMadeNow: boolean,
    ): Promise<void>;
}

function httpError(statusCode: number, text: string): Error {
    return Object.assign(new Error(`HTTP Error: ${statusCode} ${text}`), {
        code: 'HttpError',
        data: { statusCode },
    });
}

const NOT_FOUND = httpError(404, 'Not Found');

/**
 * Nadia moves her Works to a new account. The data repository of each Work lived under her old
 * Git login, so in the new account it is usually missing: the import then creates it the way the
 * first generation does, and only on a clear "not found".
 */
describe("AccountImportService, a moved Work's data repository", () => {
    let clone: string;
    let work: Record<string, unknown> & { owner: string };
    let gitFacade: Record<string, jest.Mock>;
    let workRepository: { update: jest.Mock; countByUserAndSlug: jest.Mock };

    const user = { id: 'user-2', username: 'nadia', email: 'nadia@example.com' };
    const exported = {
        slug: 'atlases',
        gitProvider: 'github',
        items: [{ name: 'Atlas', slug: 'atlas', description: 'Maps', markdown: '# Atlas' }],
    } as unknown as ExportedWork;

    beforeEach(async () => {
        clone = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'account-import-data-repo-'));
        work = {
            id: 'work-1',
            slug: 'atlases',
            userId: 'user-2',
            owner: 'nadia-old',
            storageProvider: 'user-github',
        };
        work.getRepoOwner = () => work.owner;
        gitFacade = {
            cloneOrPull: jest.fn().mockRejectedValueOnce(NOT_FOUND).mockResolvedValue(clone),
            repositoryExists: jest.fn().mockResolvedValue(false),
            createRepository: jest.fn().mockResolvedValue({
                id: '7001',
                owner: 'nadia',
                name: 'atlases-data',
                fullName: 'nadia/atlases-data',
            }),
            addAll: jest.fn().mockResolvedValue(undefined),
            getStatus: jest.fn().mockResolvedValue([{ file: 'data/atlas/atlas.yml' }]),
            commit: jest.fn().mockResolvedValue('sha-1'),
            push: jest.fn().mockResolvedValue(undefined),
        };
        workRepository = {
            update: jest.fn().mockResolvedValue(undefined),
            countByUserAndSlug: jest.fn().mockResolvedValue(1),
        };
    });

    afterEach(async () => {
        await fs.promises.rm(clone, { recursive: true, force: true });
    });

    async function importContent(isMadeNow = true): Promise<ImportResult> {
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
            gitFacade as never,
            unused,
        ) as unknown as RepoDataImport;
        const { logger } = importer as unknown as { logger: Logger };
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        const result = { warnings: [], errors: [] } as unknown as ImportResult;
        await importer.importWorkRepoData(work, exported, user, result, isMadeNow);
        return result;
    }

    it('creates the missing repository under her Git account and writes the content into it', async () => {
        const result = await importContent();

        expect(gitFacade.createRepository).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'atlases-data', isPrivate: true }),
            { userId: 'user-2', providerId: 'github', workId: 'work-1' },
        );
        expect(gitFacade.cloneOrPull).toHaveBeenLastCalledWith(
            expect.objectContaining({ owner: 'nadia', repo: 'atlases-data' }),
            { userId: 'user-2', providerId: 'github', workId: 'work-1' },
        );
        expect(fs.existsSync(path.join(clone, 'data', 'atlas', 'atlas.yml'))).toBe(true);
        expect(gitFacade.push).toHaveBeenCalled();
        expect(result.createdRepositories).toEqual(['nadia/atlases-data']);
        expect(result.worksWithoutContent).toBeUndefined();
        expect(result.warnings).toEqual([]);
    });

    it('records on the Work that it made the repository, before any content is written', async () => {
        gitFacade.cloneOrPull
            .mockReset()
            .mockRejectedValueOnce(NOT_FOUND)
            .mockRejectedValue(new Error('connection lost'));

        await importContent();

        expect(workRepository.update).toHaveBeenCalledWith('work-1', {
            dataRepositoryFullName: 'nadia/atlases-data',
            dataRepositoryId: '7001',
        });
        expect(work.dataRepositoryId).toBe('7001');
    });

    it('goes on in the repository an earlier import of the same Work made before it broke off', async () => {
        work.dataRepositoryFullName = 'nadia/atlases-data';
        work.dataRepositoryId = '7001';
        gitFacade.createRepository.mockResolvedValue({
            owner: 'nadia',
            name: 'atlases-data',
            fullName: 'nadia/atlases-data',
        });

        const result = await importContent();

        expect(gitFacade.cloneOrPull).toHaveBeenLastCalledWith(
            expect.objectContaining({ owner: 'nadia', repo: 'atlases-data' }),
            { userId: 'user-2', providerId: 'github', workId: 'work-1' },
        );
        expect(gitFacade.push).toHaveBeenCalled();
        expect(work.owner).toBe('nadia');
        expect(result.createdRepositories).toBeUndefined();
        expect(result.worksWithoutContent).toBeUndefined();
        expect(result.warnings).toEqual([]);
    });

    it('points the Work at the account the repository was created in', async () => {
        await importContent();

        expect(workRepository.update).toHaveBeenCalledWith('work-1', { owner: 'nadia' });
        expect(work.owner).toBe('nadia');
    });

    it('keeps the owner when the repository was created under the same login', async () => {
        work.owner = 'nadia';

        await importContent();

        expect(gitFacade.createRepository).toHaveBeenCalled();
        expect(workRepository.update).not.toHaveBeenCalledWith(
            'work-1',
            expect.objectContaining({ owner: expect.anything() }),
        );
    });

    it('keeps the owner, the record and the warning of a Work in use whose repository answers not found', async () => {
        gitFacade.cloneOrPull.mockReset().mockRejectedValue(NOT_FOUND);

        const isMadeNow = false;
        const result = await importContent(isMadeNow);

        expect(gitFacade.repositoryExists).not.toHaveBeenCalled();
        expect(gitFacade.createRepository).not.toHaveBeenCalled();
        expect(workRepository.update).not.toHaveBeenCalled();
        expect(work.owner).toBe('nadia-old');
        expect(result.warnings).toEqual([
            `Repo data for work "atlases" could not be imported: ${NOT_FOUND.message}`,
        ]);
        expect(result.worksWithoutContent).toEqual(['atlases']);
    });

    it.each([
        ['an answer that is no "not found"', httpError(401, 'Unauthorized')],
        ['a rate limit', httpError(429, 'Too Many Requests')],
        ['a network failure', new Error('connect ETIMEDOUT')],
    ])('creates nothing after %s and reports it as before', async (_case, error) => {
        gitFacade.cloneOrPull.mockReset().mockRejectedValue(error);

        const result = await importContent();

        expect(gitFacade.createRepository).not.toHaveBeenCalled();
        expect(result.warnings).toEqual([
            `Repo data for work "atlases" could not be imported: ${error.message}`,
        ]);
        expect(result.worksWithoutContent).toEqual(['atlases']);
    });

    it.each([
        ['the clone', 'cloneOrPull'],
        ['the creation', 'createRepository'],
    ])('says to connect a Git account when %s finds none', async (_case, call) => {
        gitFacade[call]
            .mockReset()
            .mockRejectedValue(new NoGitCredentialsError('github', 'user-2'));
        if (call === 'createRepository') {
            gitFacade.cloneOrPull.mockReset().mockRejectedValue(NOT_FOUND);
        }

        const result = await importContent();

        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(result.worksWithoutContent).toEqual(['atlases']);
        expect(result.warnings).toEqual([
            'The content of work "atlases" is in your file but not in a repository yet: no Git account is connected. Connect one in Settings > Git Providers, then import the file again.',
        ]);
    });

    it('creates nothing when the provider still answers that the repository exists', async () => {
        gitFacade.repositoryExists.mockResolvedValue(true);
        gitFacade.cloneOrPull.mockReset().mockRejectedValue(NOT_FOUND);

        await importContent();

        expect(gitFacade.createRepository).not.toHaveBeenCalled();
    });

    it('creates nothing when the provider cannot say whether the repository exists', async () => {
        gitFacade.repositoryExists.mockRejectedValue(httpError(502, 'Bad Gateway'));
        gitFacade.cloneOrPull.mockReset().mockRejectedValue(NOT_FOUND);

        await importContent();

        expect(gitFacade.createRepository).not.toHaveBeenCalled();
    });

    it('creates nothing for a Work on Ever Works Git storage', async () => {
        work.storageProvider = 'ever-works-git';
        gitFacade.cloneOrPull.mockReset().mockRejectedValue(NOT_FOUND);

        await importContent();

        expect(gitFacade.createRepository).not.toHaveBeenCalled();
    });

    it('never writes into a repository of that name that already exists in her account', async () => {
        work.dataRepositoryFullName = 'nadia-old/atlases-data';
        work.dataRepositoryId = '6001';
        gitFacade.createRepository.mockResolvedValue({
            owner: 'nadia',
            name: 'atlases-data',
            fullName: 'nadia/atlases-data',
        });

        const result = await importContent();

        expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(workRepository.update).not.toHaveBeenCalled();
        expect(result.createdRepositories).toBeUndefined();
        expect(result.worksWithoutContent).toEqual(['atlases']);
        expect(result.warnings).toEqual([
            'The content of work "atlases" is in your file but not in a repository yet: a repository named "nadia/atlases-data" already exists in your Git account and was not written into. Rename or remove it, then import the file again.',
        ]);
    });

    it('creates nothing for a Work whose short name another of her Works has', async () => {
        workRepository.countByUserAndSlug.mockResolvedValue(2);

        const result = await importContent();

        expect(workRepository.countByUserAndSlug).toHaveBeenCalledWith('user-2', 'atlases');
        expect(gitFacade.createRepository).not.toHaveBeenCalled();
        expect(workRepository.update).not.toHaveBeenCalled();
        expect(result.worksWithoutContent).toEqual(['atlases']);
        expect(result.warnings).toEqual([
            'The content of work "atlases" is in your file but not in a repository yet: another of your Works has the short name "atlases", so no data repository was created for this one. Import the file again and choose "Import with new slug" for it.',
        ]);
    });

    it('says what to do when the repository cannot be created', async () => {
        gitFacade.createRepository.mockRejectedValue(new Error('Resource not accessible'));

        const result = await importContent();

        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(result.worksWithoutContent).toEqual(['atlases']);
        expect(result.warnings).toEqual([
            'The content of work "atlases" is in your file but not in a repository yet: the repository "atlases-data" could not be created (Resource not accessible). Check in Settings > Git Providers that your connection may create repositories, then import the file again.',
        ]);
    });
});
