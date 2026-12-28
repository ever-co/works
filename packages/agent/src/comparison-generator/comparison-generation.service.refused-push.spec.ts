import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import type { ComparisonData } from '@ever-works/contracts';
import { DataRepository, type IDataConfig } from '../generators/data-generator/data-repository';
import { ComparisonGenerationService } from './comparison-generation.service';
import { dataCheckoutOf, inTurnOnSharedCheckout } from '../utils/shared-checkout.utils';
import { generateComparison, researchPair } from './comparison';

jest.mock('./comparison', () => ({
    ...jest.requireActual('./comparison'),
    researchPair: jest.fn(),
    generateComparison: jest.fn(),
}));

/** The push refusal of isomorphic-git when somebody pushed after the pull. */
const REFUSED =
    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.';

const ATLAS_VS_GLOBE = 'atlas--globe';
const COMPARISON_FILES = ['comparisons/atlas--globe', '.works/works.yml'];
const GLOBE_VS_MAPS = 'globe--maps';

const ITEMS = [
    { slug: 'atlas', name: 'Atlas', description: '', source_url: 'https://example.com/atlas' },
    { slug: 'globe', name: 'Globe', description: '', source_url: 'https://example.com/globe' },
];

function comparisonOf(slug: string): ComparisonData {
    return {
        id: slug,
        slug,
        title: 'Atlas vs Globe',
        item_a_slug: 'atlas',
        item_b_slug: 'globe',
        item_a_name: 'Atlas',
        item_b_name: 'Globe',
        category: 'maps',
        summary: 'Two ways to find a place.',
        verdict: 'It depends on the trip.',
        dimensions: [],
        sources: [],
        generated_at: '2026-12-24T10:00:00.000Z',
    };
}

/** The lock the servers share: whoever comes second gets nothing. */
function sharedLocks() {
    const held = new Set<string>();
    const runExclusive = async <T>(key: string, work: () => Promise<T>) => {
        if (held.has(key)) return { acquired: false };
        held.add(key);
        try {
            return { acquired: true, result: await work() };
        } finally {
            held.delete(key);
        }
    };
    return { runExclusive };
}

async function waitFor(condition: () => boolean): Promise<void> {
    while (!condition()) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

function stateWith(generatedPairs: string[]): IDataConfig {
    return {
        metadata: {
            comparison_state: {
                generated_pairs: generatedPairs,
                total_generated: generatedPairs.length,
            },
        },
    } as IDataConfig;
}

describe('ComparisonGenerationService, a comparison saved or removed while somebody pushes', () => {
    const work = {
        id: 'work-1',
        name: 'Field Notes',
        description: 'Notes from the field',
        kind: 'directory',
        userId: 'owner-1',
        gitProvider: 'github',
        getDataRepo: () => 'field-notes-data',
        getRepoOwner: () => 'acme',
    };

    let sharedDir: string;

    /** A facade whose branch moves with each commit and goes back with a take back. */
    function makeGitFacade(overrides: Record<string, jest.Mock> = {}) {
        let head = 'sha-0';
        let commits = 0;
        return {
            cloneOrPull: jest.fn(async () => sharedDir),
            addAll: jest.fn().mockResolvedValue(undefined),
            commit: jest.fn(async () => {
                commits += 1;
                head = `sha-${commits}`;
                return head;
            }),
            push: jest.fn().mockResolvedValue(undefined),
            pull: jest.fn().mockResolvedValue(undefined),
            resolveRef: jest.fn(async () => head),
            getCurrentBranch: jest.fn().mockResolvedValue('main'),
            resetBranchTo: jest.fn(
                async (_provider: string, _dir: string, _branch: string, sha: string) => {
                    head = sha;
                },
            ),
            isInHistoryOf: jest.fn().mockResolvedValue(null),
            removeLocalDir: jest.fn().mockResolvedValue(undefined),
            ...overrides,
        };
    }

    function makeService(gitFacade: ReturnType<typeof makeGitFacade>) {
        return new ComparisonGenerationService(
            {} as never,
            {} as never,
            {} as never,
            gitFacade as never,
            {} as never,
            { findById: jest.fn().mockResolvedValue(work) } as never,
            { createEntry: jest.fn().mockResolvedValue(undefined) } as never,
            { findByWorkAndPlugin: jest.fn().mockResolvedValue(null) } as never,
            { ensureCanEdit: jest.fn().mockResolvedValue(undefined) } as never,
            sharedLocks() as never,
        );
    }

    async function writeConfig(dir: string, config: IDataConfig): Promise<void> {
        const repository = await DataRepository.create(dir);
        await repository.writeConfig(config);
    }

    async function writeComparison(dir: string, slug: string): Promise<void> {
        const repository = await DataRepository.create(dir);
        await repository.writeComparison(comparisonOf(slug));
        await repository.writeComparisonMarkdown(slug, '# Atlas vs Globe');
    }

    async function comparisonStateIn(dir: string) {
        const repository = await DataRepository.create(dir);
        const config = await repository.getConfig();
        return config.metadata?.comparison_state;
    }

    function comparisonExistsIn(dir: string, slug: string): boolean {
        return fs.existsSync(path.join(dir, 'comparisons', slug, `${slug}.yml`));
    }

    beforeEach(async () => {
        jest.clearAllMocks();
        sharedDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-comparison-shared-'));
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        jest.spyOn(DataRepository.prototype, 'getItems').mockResolvedValue(ITEMS as never);
        jest.mocked(researchPair).mockResolvedValue({} as never);
        jest.mocked(generateComparison).mockResolvedValue({
            comparison: comparisonOf(ATLAS_VS_GLOBE),
            markdown: '# Atlas vs Globe',
        });
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await fs.promises.rm(sharedDir, { recursive: true, force: true });
    });

    it('saves a new comparison on the shared copy and stages its own files only', async () => {
        await writeConfig(sharedDir, stateWith([]));
        const gitFacade = makeGitFacade();
        const service = makeService(gitFacade);

        const result = await service.generateManualComparison(
            'work-1',
            'owner-1',
            'atlas',
            'globe',
        );

        expect(result.status).toBe('success');
        expect(comparisonExistsIn(sharedDir, ATLAS_VS_GLOBE)).toBe(true);
        expect(gitFacade.addAll).toHaveBeenCalledWith('github', sharedDir, {
            paths: COMPARISON_FILES,
        });
        expect(gitFacade.commit).toHaveBeenCalledWith(
            'github',
            sharedDir,
            'chore: add comparison - Atlas vs Globe',
            undefined,
        );
    });

    it("waits for the Work's turn on the shared copy before it saves a comparison", async () => {
        await writeConfig(sharedDir, stateWith([]));
        const gitFacade = makeGitFacade();
        const service = makeService(gitFacade);
        let endItemCall: () => void = () => undefined;
        const itemCallMayEnd = new Promise<void>((resolve) => {
            endItemCall = resolve;
        });
        let itemCall: Promise<void> = Promise.resolve();
        jest.mocked(generateComparison).mockImplementationOnce(async () => {
            itemCall = inTurnOnSharedCheckout(dataCheckoutOf(work as never), () => itemCallMayEnd);
            return { comparison: comparisonOf(ATLAS_VS_GLOBE), markdown: '# Atlas vs Globe' };
        });

        const comparison = service.generateManualComparison('work-1', 'owner-1', 'atlas', 'globe');
        await waitFor(() => jest.mocked(generateComparison).mock.calls.length === 1);
        await new Promise((resolve) => setImmediate(resolve));
        const committedDuringItemCall = gitFacade.commit.mock.calls.length;
        endItemCall();
        await itemCall;

        expect(committedDuringItemCall).toBe(0);
        expect((await comparison).status).toBe('success');
        expect(gitFacade.commit).toHaveBeenCalledTimes(1);
    });

    it('answers a second comparison asked while the first is still being made that one is in progress', async () => {
        await writeConfig(sharedDir, stateWith([]));
        let finishFirst: () => void = () => undefined;
        jest.mocked(generateComparison).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finishFirst = () =>
                        resolve({
                            comparison: comparisonOf(ATLAS_VS_GLOBE),
                            markdown: '# Atlas vs Globe',
                        });
                }),
        );
        const service = makeService(makeGitFacade());

        const first = service.generateManualComparison('work-1', 'owner-1', 'atlas', 'globe');
        await waitFor(() => jest.mocked(generateComparison).mock.calls.length === 1);
        const second = await service.generateManualComparison(
            'work-1',
            'owner-1',
            'atlas',
            'globe',
        );
        finishFirst();

        expect(second.status).toBe('skipped');
        expect((await first).status).toBe('success');
        expect(generateComparison).toHaveBeenCalledTimes(1);
    });

    it('writes the comparison again onto the pulled copy when its push is refused', async () => {
        await writeConfig(sharedDir, stateWith([]));
        const gitFacade = makeGitFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
            pull: jest.fn(async () => {
                await writeConfig(sharedDir, stateWith([GLOBE_VS_MAPS]));
            }),
        });
        const service = makeService(gitFacade);

        const result = await service.generateManualComparison(
            'work-1',
            'owner-1',
            'atlas',
            'globe',
        );

        expect(result.status).toBe('success');
        expect(gitFacade.resetBranchTo).toHaveBeenCalledWith(
            'github',
            sharedDir,
            'main',
            'sha-0',
            COMPARISON_FILES,
        );
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
        expect(generateComparison).toHaveBeenCalledTimes(1);
        const state = await comparisonStateIn(sharedDir);
        expect(state?.generated_pairs).toEqual([GLOBE_VS_MAPS, ATLAS_VS_GLOBE]);
        expect(state?.total_generated).toBe(2);
        expect(comparisonExistsIn(sharedDir, ATLAS_VS_GLOBE)).toBe(true);
    });

    it('removes a comparison and stages its folder and the settings only', async () => {
        await writeConfig(sharedDir, stateWith([ATLAS_VS_GLOBE]));
        await writeComparison(sharedDir, ATLAS_VS_GLOBE);
        const gitFacade = makeGitFacade();
        const service = makeService(gitFacade);

        const result = await service.deleteComparison('work-1', 'owner-1', ATLAS_VS_GLOBE);

        expect(result.status).toBe('success');
        expect(comparisonExistsIn(sharedDir, ATLAS_VS_GLOBE)).toBe(false);
        const state = await comparisonStateIn(sharedDir);
        expect(state?.generated_pairs).toEqual([]);
        expect(state?.total_generated).toBe(0);
        expect(gitFacade.addAll).toHaveBeenCalledWith('github', sharedDir, {
            paths: COMPARISON_FILES,
        });
    });

    it('answers that a comparison the data repository does not hold is not found, and pushes nothing', async () => {
        await writeConfig(sharedDir, stateWith([]));
        const gitFacade = makeGitFacade();
        const service = makeService(gitFacade);

        const result = await service.deleteComparison('work-1', 'owner-1', ATLAS_VS_GLOBE);

        expect(result).toEqual({
            status: 'error',
            message: `Comparison not found: ${ATLAS_VS_GLOBE}`,
        });
        expect(gitFacade.commit).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
    });

    it('removes the comparison again from the pulled copy when its push is refused', async () => {
        await writeConfig(sharedDir, stateWith([ATLAS_VS_GLOBE]));
        await writeComparison(sharedDir, ATLAS_VS_GLOBE);
        const gitFacade = makeGitFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
            pull: jest.fn(async () => {
                await writeConfig(sharedDir, stateWith([ATLAS_VS_GLOBE, GLOBE_VS_MAPS]));
                await writeComparison(sharedDir, ATLAS_VS_GLOBE);
            }),
        });
        const service = makeService(gitFacade);

        const result = await service.deleteComparison('work-1', 'owner-1', ATLAS_VS_GLOBE);

        expect(result.status).toBe('success');
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
        expect(comparisonExistsIn(sharedDir, ATLAS_VS_GLOBE)).toBe(false);
        const state = await comparisonStateIn(sharedDir);
        expect(state?.generated_pairs).toEqual([GLOBE_VS_MAPS]);
        expect(state?.total_generated).toBe(1);
    });
});
