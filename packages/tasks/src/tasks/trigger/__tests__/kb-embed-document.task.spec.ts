import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * `kb-embed-document`: what the task makes of the API's answer. The API does the
 * work (`KnowledgeBaseEmbedService`, whose spec holds what is embedded, stored
 * and paid for).
 *
 * On a demo instance (`DEMO=true`) there are no embeddings: the document simply
 * has no semantic signal (KB search runs lexical-only), so the run is skipped
 * and acked, not failed and retried. A failure of the embedder still fails the
 * run, so Trigger.dev's retry/backoff applies.
 *
 * The worker modules are mocked (they pull the whole worker graph in);
 * `knowledge-base-jobs.worker.spec.ts` runs the task in the real container.
 */

const h = vi.hoisted(() => ({
    recorded: [] as Array<{ run: (payload: unknown) => Promise<unknown> }>,
    embedDocument: vi.fn(),
    resolveForWork: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn() },
}));

vi.mock('@trigger.dev/sdk', () => ({
    task: (params: { run: (payload: unknown) => Promise<unknown> }) => {
        h.recorded.push(params);
        return params;
    },
    logger: h.logger,
}));
vi.mock('../../../trigger/worker/modules/trigger-internal.module', () => ({
    KNOWLEDGE_BASE_JOBS: 'KnowledgeBaseJobs',
}));
vi.mock('../../../trigger/worker/services/trigger-internal-api.client', () => ({
    TriggerInternalApiError: class TriggerInternalApiError extends Error {},
}));
vi.mock('../../../trigger/worker/services/tenant-runtime-binding-resolver.service', () => ({
    TenantRuntimeBindingResolverService: class TenantRuntimeBindingResolverService {},
}));
vi.mock('../../../trigger/worker/utils/worker-context.utils', () => ({
    withWorkerContext: async (_name: string, fn: (ctx: unknown) => Promise<unknown>) => {
        const byName: Record<string, unknown> = {
            TenantRuntimeBindingResolverService: { resolveForWork: h.resolveForWork },
            KnowledgeBaseJobs: { embedDocument: h.embedDocument },
        };
        return fn({
            get: (token: string | { name: string }) =>
                byName[typeof token === 'string' ? token : token.name],
        });
    },
}));

import '../kb-embed-document.task';

const PAYLOAD = { workId: 'w1', documentId: 'd1' };
const run = () => h.recorded[0].run(PAYLOAD);

describe('kb-embed-document task', () => {
    beforeEach(() => {
        h.embedDocument.mockReset();
        h.resolveForWork.mockReset().mockResolvedValue({ status: 'no-binding' });
    });

    it('skips and acks when embeddings are disabled in the demo', async () => {
        h.embedDocument.mockResolvedValue({
            status: 'done',
            result: { status: 'skipped', reason: 'embeddings-disabled' },
        });

        await expect(run()).resolves.toEqual({
            status: 'skipped',
            reason: 'embeddings-disabled',
            workId: 'w1',
            documentId: 'd1',
        });
    });

    it('still fails on any embedder error so Trigger.dev retries it', async () => {
        h.embedDocument.mockResolvedValue({
            status: 'failed',
            message: 'Embedding call failed: 503',
        });

        await expect(run()).rejects.toThrow('Embedding call failed: 503');
    });

    it('completes when the chunks are stored', async () => {
        h.embedDocument.mockResolvedValue({
            status: 'done',
            result: { status: 'completed', chunkCount: 1, model: 'e-model' },
        });

        await expect(run()).resolves.toEqual({
            status: 'completed',
            chunkCount: 1,
            model: 'e-model',
            workId: 'w1',
            documentId: 'd1',
        });
        expect(h.embedDocument).toHaveBeenCalledWith('w1', 'd1', expect.any(String));
    });

    it('skips without asking the API when the credentials of the run were rotated away', async () => {
        h.resolveForWork.mockResolvedValue({ status: 'drained', providerId: 'trigger' });

        await expect(run()).resolves.toEqual({
            status: 'skipped',
            reason: 'credentials-drained',
            workId: 'w1',
            documentId: 'd1',
        });
        expect(h.embedDocument).not.toHaveBeenCalled();
    });
});
