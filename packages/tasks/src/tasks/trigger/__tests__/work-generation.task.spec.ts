import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `work-generation`'s failure hook writes the run's status again after the run's own catch did. It
 * wrote only the sentence, so the code and the repository the catch had kept were gone again.
 */

type FailureHook = (args: { payload: unknown; error: unknown }) => Promise<void>;

const h = vi.hoisted(() => ({
    params: null as null | { onFailure: FailureHook },
    handleFailure: vi.fn(),
    markRunFailed: vi.fn(),
}));

vi.mock('@trigger.dev/sdk', () => ({
    task: (params: { onFailure: FailureHook }) => {
        h.params = params;
        return params;
    },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../trigger/worker/orchestrators/trigger-generation.orchestrator', () => ({
    TriggerGenerationOrchestrator: class TriggerGenerationOrchestrator {},
}));
vi.mock('../../../trigger/worker/services/tenant-runtime-binding-resolver.service', () => ({
    TenantRuntimeBindingResolverService: class TenantRuntimeBindingResolverService {},
}));
vi.mock('../../../trigger/worker/utils/worker-context.utils', () => ({
    withWorkerContext: (_name: string, run: (context: unknown) => Promise<unknown>) =>
        run({ get: () => ({ markRunFailed: h.markRunFailed }) }),
}));
vi.mock('../../../trigger/worker/utils/task-context.utils', () => ({
    createTaskContext: async () => ({
        orchestrator: { handleFailure: h.handleFailure },
        work: { id: 'work-1' },
    }),
}));

import '../work-generation.task';

const SENTENCE =
    'Website repository mara-lind/bakery-website already exists and holds nothing made for this Work, so nothing was written to it. Rename or move that repository on GitHub, or create this Work again under another name, then run it again.';
const payload = { workId: 'work-1', historyId: 'history-1', triggerSource: 'user' };

function onFailure(error: unknown): Promise<void> {
    return (h.params as { onFailure: FailureHook }).onFailure({ payload, error });
}

describe('work-generation task, when the run fails', () => {
    beforeEach(() => h.handleFailure.mockReset());

    it('hands on the code and the repository of a refused website repository', async () => {
        await onFailure(
            new ConflictException({
                status: 'error',
                code: 'website_repository_taken',
                repository: 'mara-lind/bakery-website',
                message: SENTENCE,
            }),
        );

        expect(h.handleFailure).toHaveBeenCalledWith(
            expect.objectContaining({
                errorMessage: SENTENCE,
                errorDetails: {
                    errorCode: 'website_repository_taken',
                    errorRepository: 'mara-lind/bakery-website',
                },
            }),
        );
    });

    it('hands on no code for an error without one', async () => {
        await onFailure(new Error('pipeline crashed'));

        expect(h.handleFailure).toHaveBeenCalledWith(
            expect.objectContaining({ errorMessage: 'pipeline crashed', errorDetails: {} }),
        );
    });
});
