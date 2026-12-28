import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prompt = vi.hoisted(() => vi.fn());
const canAsk = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
    getGitProviders: vi.fn(),
    checkGitProviderConnection: vi.fn(),
    getDeployProviders: vi.fn(),
    getGitProviderOrganizations: vi.fn(),
    analyzeRepository: vi.fn(),
    analyzeForLinking: vi.fn(),
    importWork: vi.fn(),
}));

vi.mock('inquirer', () => ({ default: { prompt } }));
vi.mock('ora', () => ({
    default: () => {
        const spinner = { start: () => spinner, stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
        return spinner;
    },
}));
vi.mock('../../auth', () => ({
    requireAuth: vi.fn(async () => ({ token: 'token' })),
    getCredentials: vi.fn(async () => ({ token: 'token' })),
}));
vi.mock('../../../services/api.service', () => ({ getApiService: () => api }));
vi.mock('../../../utils/terminal', () => ({ canAsk }));

import { importCommand } from '../import';

class Exit extends Error {
    constructor(readonly code: number) {
        super(`exit ${code}`);
    }
}

const URL = 'https://github.com/acme/tools-data';

const dataRepository = {
    sourceUrl: URL,
    owner: 'acme',
    repo: 'tools-data',
    detectedType: 'data_repo',
    isPublic: true,
    requiresAuth: false,
    structure: {
        hasConfig: true,
        hasDataFolder: true,
        hasReadme: true,
        itemCount: 42,
        categoryCount: 6,
    },
};

const notRecognised = {
    ...dataRepository,
    repo: 'notes',
    detectedType: null,
    structure: { hasConfig: false, hasDataFolder: false, hasReadme: true },
};

describe('work import', () => {
    let printed: string;
    let failed: string;

    const run = async (...args: string[]): Promise<number> => {
        printed = '';
        failed = '';
        try {
            await importCommand.parseAsync([URL, ...args], { from: 'user' });
        } catch (error) {
            if (!(error instanceof Exit)) throw error;
            return error.code;
        }
        return 0;
    };

    /** What the person types: the name offered, then the answer to the last question. */
    const answer = (isAgreed: boolean) => {
        canAsk.mockReturnValue(true);
        prompt.mockImplementation(async ([question]) => {
            if (question.name === 'name') return { name: question.default };
            return { proceed: isAgreed };
        });
    };

    beforeEach(() => {
        // Commander keeps the options of the last run on the command.
        ['name', 'link', 'owner', 'gitProvider', 'yes', 'json'].forEach((option) =>
            importCommand.setOptionValue(option, undefined),
        );
        canAsk.mockReturnValue(false);
        const github = { id: 'github', name: 'GitHub', enabled: true };
        api.getGitProviders.mockResolvedValue({ providers: [github] });
        api.checkGitProviderConnection.mockResolvedValue({ connected: true, username: 'paul' });
        api.getDeployProviders.mockResolvedValue({ providers: [] });
        api.getGitProviderOrganizations.mockResolvedValue({
            success: true,
            organizations: [{ login: 'Acme' }],
        });
        api.analyzeRepository.mockResolvedValue(dataRepository);
        api.importWork.mockResolvedValue({
            status: 'success',
            workId: 'work-1',
            message: 'Import started',
        });
        vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
            // eslint-disable-next-line no-control-regex
            printed += `${parts.join(' ').replace(/\u001b\[\d+m/g, '')}\n`;
        });
        vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
            failed += `${parts.join(' ')}\n`;
        });
        vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
            printed += String(text);
            return true;
        });
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Exit(Number(code));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetAllMocks();
    });

    it('shows what was found, then copies it under the account and prints the new Work', async () => {
        answer(true);

        expect(await run()).toBe(0);

        expect(printed).toContain('acme/tools-data (public)');
        expect(printed).toContain('Items: 42');
        expect(printed).toContain('under paul');
        expect(api.importWork).toHaveBeenCalledWith({
            sourceUrl: URL,
            sourceType: 'data_repo',
            name: 'Tools',
            owner: 'paul',
            organization: false,
            gitProvider: 'github',
            sync: false,
        });
        expect(printed).toContain('Id: work-1');
        expect(printed).toMatch(/Address: .*\/works\/work-1/);
    });

    it('creates nothing when the person says no', async () => {
        answer(false);

        expect(await run()).toBe(0);

        expect(api.importWork).not.toHaveBeenCalled();
        expect(printed).toContain('Nothing was created');
    });

    it('runs from a script with --yes and answers with one object', async () => {
        expect(await run('--yes', '--json', '--name', 'Tool list', '--owner', 'acme')).toBe(0);

        expect(prompt).not.toHaveBeenCalled();
        expect(api.importWork).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Tool list', owner: 'Acme', organization: true }),
        );
        expect(JSON.parse(printed).data).toMatchObject({ id: 'work-1', status: 'importing' });
    });

    it('asks for --yes before it reads anything when nobody can answer', async () => {
        expect(await run()).toBe(2);

        expect(failed).toContain('--yes');
        expect(api.analyzeRepository).not.toHaveBeenCalled();
    });

    it('links the data repository that lies beside the one given', async () => {
        api.analyzeRepository.mockResolvedValue({
            ...dataRepository,
            sourceUrl: 'https://github.com/acme/tools',
            repo: 'tools',
            detectedType: 'awesome_readme',
            relatedDataRepo: { owner: 'acme', name: 'tools-data' },
        });
        api.analyzeForLinking.mockResolvedValue({
            canLink: true,
            itemCount: 42,
            relatedRepos: {
                data: { exists: true, name: 'tools-data' },
                markdown: { exists: true, name: 'tools' },
                website: { exists: false, name: null },
            },
        });

        expect(await run('--link', '--yes')).toBe(0);

        expect(api.importWork).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceUrl: URL,
                sourceType: 'link_existing',
                owner: 'acme',
                organization: true,
            }),
        );
        expect(printed).toContain('Website repository: none');
    });

    it('links a repository of the own account, however its address is written', async () => {
        const sourceUrl = 'https://github.com/PAUL/tools-data';
        api.analyzeRepository.mockResolvedValue({ ...dataRepository, sourceUrl, owner: 'PAUL' });
        api.analyzeForLinking.mockResolvedValue({
            canLink: true,
            relatedRepos: {
                data: { exists: true, name: 'tools-data' },
                markdown: { exists: false, name: null },
                website: { exists: false, name: null },
            },
        });

        expect(await run('--link', '--yes')).toBe(0);

        expect(api.importWork).toHaveBeenCalledWith(
            expect.objectContaining({ sourceUrl, owner: 'paul', organization: false }),
        );
    });

    it('says why a repository cannot be linked', async () => {
        api.analyzeForLinking.mockResolvedValue({
            canLink: false,
            error: 'You do not have write access to this repository',
        });

        expect(await run('--link', '--yes')).toBe(1);

        expect(failed).toContain('You do not have write access');
        expect(api.importWork).not.toHaveBeenCalled();
    });

    it('leaves a repository it does not recognise to the person, never to a script', async () => {
        api.analyzeRepository.mockResolvedValue(notRecognised);

        expect(await run('--yes')).toBe(1);
        expect(failed).toContain('without --yes');
        expect(api.importWork).not.toHaveBeenCalled();
    });

    it('stops with the reason when the repository cannot be read', async () => {
        api.analyzeRepository.mockResolvedValue({
            ...notRecognised,
            error: 'Repository not found.',
        });

        expect(await run('--yes')).toBe(1);
        expect(failed).toContain('Repository not found.');
    });
});
