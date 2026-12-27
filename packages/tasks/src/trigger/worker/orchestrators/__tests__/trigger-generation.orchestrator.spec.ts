import { describe, expect, it, vi } from 'vitest';
import { GenerateStatusType } from '@ever-works/agent/entities';
import type { DataGeneratorService } from '@ever-works/agent/generators';
import type {
    MarkdownGeneratorService,
    WebsiteGeneratorService,
} from '@ever-works/agent/generators';
import type { WorkOperationsService } from '@ever-works/agent/work-operations';
import { TriggerGenerationOrchestrator } from '../trigger-generation.orchestrator';

/**
 * A generation the AI provider refuses (OpenRouter's 402 on an account with no credits) must leave
 * on the Work what to do about it, followed by the provider's own words: `generateStatus.error` and
 * the history's `errorMessage` end with "Insufficient credits. Add more using …", once, and do not
 * read "AI_NoOutputGeneratedError: No output generated…" or repeat the provider text behind its
 * error name.
 *
 * The data-generator result below is the shape `DataGeneratorService.initialize` returns for a
 * failed pipeline (see its spec): `message` is the error's own message, `cause` the error itself.
 */

const CREDITS_MESSAGE =
    'Insufficient credits. Add more using https://openrouter.ai/settings/credits';

function providerRefusal(): Error {
    return Object.assign(new Error(CREDITS_MESSAGE), { name: 'AI_APICallError', statusCode: 402 });
}

function build(generated: unknown) {
    const workOperations = {
        getGenerateStatus: vi.fn().mockResolvedValue({ status: GenerateStatusType.GENERATING }),
        recordGenerationStartTime: vi.fn().mockResolvedValue(undefined),
        recordGenerationFinishTime: vi.fn().mockResolvedValue(undefined),
        updateGenerateStatus: vi.fn().mockResolvedValue(undefined),
        updateGenerationHistory: vi.fn().mockResolvedValue(undefined),
        appendGenerationLogs: vi.fn().mockResolvedValue(undefined),
        updateGenerateRecentLogs: vi.fn().mockResolvedValue(undefined),
        emitGenerationCompleted: vi.fn().mockResolvedValue(undefined),
    };
    const dataGenerator = { initialize: vi.fn().mockResolvedValue(generated) };
    const markdownGenerator = { initialize: vi.fn() };
    const websiteGenerator = { initialize: vi.fn() };

    const orchestrator = new TriggerGenerationOrchestrator(
        dataGenerator as unknown as DataGeneratorService,
        markdownGenerator as unknown as MarkdownGeneratorService,
        websiteGenerator as unknown as WebsiteGeneratorService,
        workOperations as unknown as WorkOperationsService,
    );
    return { orchestrator, workOperations, markdownGenerator, websiteGenerator };
}

const work = { id: 'work-1', name: 'AI robots', generateStatus: null } as never;
const user = { id: 'user-1' } as never;

describe('TriggerGenerationOrchestrator: a generation the AI provider refuses', () => {
    it("stores the provider's message, once, as the Work's generateStatus.error and the history errorMessage", async () => {
        const refusal = providerRefusal();
        const { orchestrator, workOperations, markdownGenerator, websiteGenerator } = build({
            success: false,
            error: { code: 'GENERATION_FAILED', message: refusal.message, cause: refusal },
            warnings: [],
        });

        await expect(
            orchestrator.run({ work, user, dto: {} as never, historyId: 'history-1' }),
        ).rejects.toThrow(CREDITS_MESSAGE);

        const [, stored] = workOperations.updateGenerateStatus.mock.lastCall!;
        const [explanation, ...rest] = stored.error.split(CREDITS_MESSAGE);
        expect(stored.status).toBe(GenerateStatusType.ERROR);
        expect(explanation).toContain('has run out of credits');
        expect(rest).toEqual(['']);
        expect(workOperations.updateGenerationHistory).toHaveBeenCalledWith(
            'work-1',
            'history-1',
            expect.objectContaining({
                status: GenerateStatusType.ERROR,
                errorMessage: stored.error,
            }),
        );
        expect(markdownGenerator.initialize).not.toHaveBeenCalled();
        expect(websiteGenerator.initialize).not.toHaveBeenCalled();
    });
});

describe('TriggerGenerationOrchestrator: the website step', () => {
    const ok = (overrides: Record<string, unknown>) => ({
        success: true,
        prUpdate: null,
        stats: { newItemsCount: 0, updatedItemsCount: 0, totalItemsCount: 0 },
        hasExistingItems: false,
        warnings: [],
        ...overrides,
    });

    it('generates the website of a landing page, which writes site copy and no items', async () => {
        const { orchestrator, markdownGenerator, websiteGenerator } = build(
            ok({ siteContentWritten: true }),
        );

        await orchestrator.run({ work, user, dto: {} as never, historyId: 'history-1' });

        expect(websiteGenerator.initialize).toHaveBeenCalledTimes(1);
        // No items: the {provider} repository README has nothing to list.
        expect(markdownGenerator.initialize).not.toHaveBeenCalled();
    });

    it.each([
        ['the data repository already had items', { hasExistingItems: true }],
        [
            'the run added items',
            { stats: { newItemsCount: 2, updatedItemsCount: 0, totalItemsCount: 2 } },
        ],
    ])('generates the website when %s', async (_label, overrides) => {
        const { orchestrator, websiteGenerator } = build(ok(overrides));

        await orchestrator.run({ work, user, dto: {} as never, historyId: 'history-1' });

        expect(websiteGenerator.initialize).toHaveBeenCalledTimes(1);
    });

    it('still skips the website when a run wrote neither items nor site copy', async () => {
        const { orchestrator, websiteGenerator } = build(ok({}));

        await orchestrator.run({ work, user, dto: {} as never, historyId: 'history-1' });

        expect(websiteGenerator.initialize).not.toHaveBeenCalled();
    });

    it('keeps in the run’s warnings what the website step says it left as it is', async () => {
        const left = 'apps/web/lib/site.config.ts was changed in the website repository';
        const { orchestrator, websiteGenerator, workOperations } = build(
            ok({ siteContentWritten: true, warnings: ['one item had no image'] }),
        );
        websiteGenerator.initialize.mockImplementation(
            async (
                _work: unknown,
                _user: unknown,
                _method: unknown,
                options: { onWarning: (warning: string) => void },
            ) => {
                options.onWarning(left);
            },
        );

        await orchestrator.run({ work, user, dto: {} as never, historyId: 'history-1' });

        expect(workOperations.updateGenerationHistory).toHaveBeenCalledWith(
            'work-1',
            'history-1',
            expect.objectContaining({ warnings: ['one item had no image', left] }),
        );
    });
});
