jest.mock('@src/generators/markdown-generator/markdown-generator.service', () => ({
    MarkdownGeneratorService: class MarkdownGeneratorService {},
}));
jest.mock('@src/generators/website-generator/website-generator.service', () => ({
    WebsiteGeneratorService: class WebsiteGeneratorService {},
}));

import { DataRepository } from '../../generators/data-generator/data-repository';
import { WorkImportService } from '../../services/work-import.service';
import { expectPullAfterTheSave } from '../../utils/__tests__/hold-turn.fixture';
import { inTurnOnSharedCheckout } from '../../utils/shared-checkout.utils';
import { ImportExecutorService } from '../import-executor.service';

const SOURCE = { owner: 'acme', repo: 'field-notes-data' };
const CHECKOUT = { providerId: 'github', ...SOURCE };

type Args<T extends new (...args: never[]) => unknown> = ConstructorParameters<T>;

/** The writer of an import takes the turn on a copy itself, here the one that was just read. */
const writeInTurn = () =>
    inTurnOnSharedCheckout(CHECKOUT, async () => ({
        success: true,
        stats: { newItemsCount: 0, updatedItemsCount: 0 },
    }));

describe('the source of an import is a data repository somebody saves in', () => {
    const user = { id: 'user-1' } as never;
    const work = {
        id: 'work-2',
        name: 'Atlases',
        kind: 'directory',
        gitProvider: 'github',
        resolveCommitter: () => undefined,
    } as never;
    let gitFacade: Record<string, jest.Mock>;

    beforeEach(() => {
        gitFacade = {
            cloneOrPull: jest.fn().mockResolvedValue('/tmp/field-notes-data'),
            getWebUrl: jest.fn().mockResolvedValue('https://git.example.com/acme/field-notes-data'),
            hasValidCredentials: jest.fn().mockResolvedValue(true),
            getAccessToken: jest.fn().mockResolvedValue('token'),
        };
        jest.spyOn(DataRepository, 'create').mockResolvedValue({
            getItems: jest.fn().mockResolvedValue([{ name: 'Atlas', slug: 'atlas' }]),
            getCategories: jest.fn().mockResolvedValue([]),
            getTags: jest.fn().mockResolvedValue([]),
            getConfig: jest.fn().mockResolvedValue({}),
        } as unknown as DataRepository);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function makeExecutor(): ImportExecutorService {
        const exists = { exists: true };
        const args = [
            gitFacade,
            { initializeWithImportedData: writeInTurn },
            { initialize: jest.fn() },
            { initialize: jest.fn() },
            {
                analyzeForLinking: async () => ({
                    canLink: true,
                    relatedRepos: { markdown: exists, website: exists },
                }),
            },
            {},
        ] as unknown as Args<typeof ImportExecutorService>;
        return new ImportExecutorService(...args);
    }

    function sync(): Promise<{ success: boolean }> {
        const none = {};
        const args = [
            { update: jest.fn() },
            none,
            { updateWithImportedData: writeInTurn },
            none,
            none,
            gitFacade,
            none,
            none,
            { loadFromRepository: async () => null },
            none,
            none,
            none,
            { emit: jest.fn() },
        ] as unknown as Args<typeof WorkImportService>;
        const service = new WorkImportService(...args);
        return service['syncFromDataRepo'](work, user, SOURCE);
    }

    it.each([
        [
            'a first import',
            () => makeExecutor().importFromDataRepo({ work, user, source: SOURCE, token: 'token' }),
        ],
        [
            'a link to the repository',
            () =>
                makeExecutor().linkExistingDataRepo({ work, user, source: SOURCE, token: 'token' }),
        ],
        ['a sync', sync],
    ])(
        'has %s read it after the save, and give its turn back before it writes',
        async (_name, run) => {
            let result: Promise<{ success: boolean }>;
            await expectPullAfterTheSave(CHECKOUT, gitFacade.cloneOrPull, () => {
                result = run();
                return result;
            });

            await expect(result).resolves.toMatchObject({ success: true });
        },
    );
});
