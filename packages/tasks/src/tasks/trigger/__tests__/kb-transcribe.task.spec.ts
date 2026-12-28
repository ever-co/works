import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * `kb-transcribe` — what the task does with the API's answer.
 *
 * An outcome is acked, also when there is no text: on a demo instance
 * (`DEMO=true`) the API answers `transcription-disabled`, and a lasting problem
 * is already on the upload's row. Any error still propagates so Trigger.dev's
 * retry/backoff applies, and the row is marked failed after the last try.
 *
 * The worker modules are mocked; `knowledge-base-jobs.worker.spec.ts` runs the
 * task in the container the worker really boots.
 */

const h = vi.hoisted(() => ({
    recorded: [] as Array<{
        run: (payload: unknown) => Promise<unknown>;
        onFailure: (params: { payload: unknown }) => Promise<void>;
    }>,
    transcribeRecording: vi.fn(),
    failRecording: vi.fn(),
    resolveForWork: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), log: vi.fn() },
}));

vi.mock('@trigger.dev/sdk', () => ({
    task: (params: (typeof h.recorded)[number]) => {
        h.recorded.push(params);
        return params;
    },
    logger: h.logger,
}));
vi.mock('@ever-works/agent/tasks', () => ({}));
vi.mock('@ever-works/agent/services', () => ({ RECORDING_MAX_BYTES: 1 }));
vi.mock('../../../trigger/worker/modules/trigger-internal.module', () => ({
    KNOWLEDGE_BASE_JOBS: 'KnowledgeBaseJobs',
}));
vi.mock('../../../trigger/worker/services/tenant-runtime-binding-resolver.service', () => ({
    TenantRuntimeBindingResolverService: class TenantRuntimeBindingResolverService {},
}));
vi.mock('../../../trigger/worker/utils/worker-context.utils', () => ({
    withWorkerContext: async (_name: string, fn: (ctx: unknown) => Promise<unknown>) => {
        const jobs = {
            transcribeRecording: h.transcribeRecording,
            failRecording: h.failRecording,
        };
        const binding = { resolveForWork: h.resolveForWork };
        return fn({ get: (token: unknown) => (token === 'KnowledgeBaseJobs' ? jobs : binding) });
    },
}));

import '../kb-transcribe.task';

const PAYLOAD = {
    workId: 'w1',
    uploadId: 'u1',
    sourceStoragePath: 'kb-originals/normalized/x.mp3',
    sourceMimeType: 'audio/mpeg',
};
const run = () => h.recorded[0].run(PAYLOAD);

describe('kb-transcribe task', () => {
    beforeEach(() => {
        h.transcribeRecording.mockReset();
        h.failRecording.mockReset();
        h.resolveForWork.mockReset().mockResolvedValue({ status: 'no-binding' });
    });

    it('skips and acks when transcription is disabled in the demo', async () => {
        const result = { status: 'skipped', reason: 'transcription-disabled' };
        h.transcribeRecording.mockResolvedValue({ status: 'done', result });

        await expect(run()).resolves.toEqual({
            status: 'skipped',
            reason: 'transcription-disabled',
            workId: 'w1',
            uploadId: 'u1',
        });
    });

    it('acks a problem no further try solves', async () => {
        const result = { status: 'failed', reason: 'no-provider' };
        h.transcribeRecording.mockResolvedValue({ status: 'done', result });

        await expect(run()).resolves.toMatchObject({ status: 'failed', reason: 'no-provider' });
        expect(h.failRecording).not.toHaveBeenCalled();
    });

    it('still fails on any other error so Trigger.dev retries it', async () => {
        h.transcribeRecording.mockResolvedValue({ status: 'failed', message: 'provider 502' });

        await expect(run()).rejects.toThrow('provider 502');
        expect(h.failRecording).not.toHaveBeenCalled();
    });

    it('marks the row failed after the last try', async () => {
        await h.recorded[0].onFailure({ payload: PAYLOAD });

        expect(h.failRecording).toHaveBeenCalledWith('w1', 'u1', 'failed');
    });

    it('offers a Retry when the credentials were replaced meanwhile', async () => {
        h.resolveForWork.mockResolvedValue({ status: 'drained' });

        await expect(run()).resolves.toMatchObject({
            status: 'skipped',
            reason: 'credentials-drained',
        });
        expect(h.failRecording).toHaveBeenCalledWith('w1', 'u1', 'failed');
        expect(h.transcribeRecording).not.toHaveBeenCalled();
    });

    it('completes with the transcript document', async () => {
        const result = {
            status: 'completed',
            documentId: 'd1',
            providerId: 'whisper-1',
            durationSeconds: 3,
            tokensUsed: 0,
        };
        h.transcribeRecording.mockResolvedValue({ status: 'done', result });

        await expect(run()).resolves.toMatchObject({ status: 'completed', documentId: 'd1' });
    });
});
