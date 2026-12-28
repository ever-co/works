import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const h = vi.hoisted(() => ({
    extractSound: vi.fn(),
    api: { downloadRecording: vi.fn(), sendRecordingSound: vi.fn() },
    jobs: { failRecording: vi.fn() },
    resolveForWork: vi.fn(),
    ApiClient: class TriggerInternalApiClient {},
    ApiError: class TriggerInternalApiError extends Error {
        constructor(
            readonly status: number,
            body: string,
        ) {
            super(`Trigger internal API request failed (${status}): ${body}`);
        }
    },
}));

vi.mock('@trigger.dev/sdk', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));
vi.mock('@ever-works/agent/services', () => ({ RECORDING_MAX_BYTES: 10 }));
vi.mock('@ever-works/agent/config', () => ({
    config: { kb: { getAudioOutputExt: () => 'mp3' } },
}));
vi.mock('../../modules/trigger-internal.module', () => ({ KNOWLEDGE_BASE_JOBS: 'jobs' }));
vi.mock('../../services/tenant-runtime-binding-resolver.service', () => ({
    TenantRuntimeBindingResolverService: 'binding',
}));
vi.mock('../../services/trigger-internal-api.client', () => ({
    TriggerInternalApiClient: h.ApiClient,
    TriggerInternalApiError: h.ApiError,
}));
vi.mock('../../utils/worker-context.utils', () => ({
    withWorkerContext: async (_name: string, fn: (ctx: unknown) => Promise<unknown>) =>
        fn({
            get: (token: unknown) => {
                if (token === h.ApiClient) return h.api;
                if (token === 'jobs') return h.jobs;
                return { resolveForWork: h.resolveForWork };
            },
        }),
}));
vi.mock('../recording-sound', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../recording-sound')>()),
    extractSound: h.extractSound,
}));

import { convertRecording } from '../convert-recording';
import { RecordingProblemError } from '../recording-sound';

const IDS = { workId: 'work-1', uploadId: 'upload-1' };
const PAYLOAD = {
    ...IDS,
    mediaKind: 'video',
    originalSha256: 'a',
    originalMimeType: 'video/quicktime',
} as const;
const convert = () => convertRecording('Test', PAYLOAD);

describe('convertRecording', () => {
    let folder: string;

    beforeEach(() => {
        vi.resetAllMocks();
        h.resolveForWork.mockResolvedValue({ status: 'no-binding' });
        h.api.downloadRecording.mockImplementation(async (_work, _upload, target: string) => {
            folder = dirname(target);
            await writeFile(target, 'picture and sound');
        });
        h.extractSound.mockImplementation((_input, output: string) => writeFile(output, 'sound'));
    });

    it('sends the sound to the API and leaves nothing behind', async () => {
        await expect(convert()).resolves.toEqual({ status: 'completed', soundBytes: 5, ...IDS });

        expect(h.api.sendRecordingSound).toHaveBeenCalledWith(
            'work-1',
            'upload-1',
            Buffer.from('sound'),
            'audio/mpeg',
        );
        expect(existsSync(folder)).toBe(false);
    });

    it.each([
        ['no-converter', () => Promise.reject(new RecordingProblemError('no-converter'))],
        ['too-large', (_in: string, out: string) => writeFile(out, 'eleven byte')],
        ['no-sound', (_in: string, out: string) => writeFile(out, '')],
    ])('puts %s on the row, and is done', async (problem, extract) => {
        h.extractSound.mockImplementation(extract);

        await expect(convert()).resolves.toEqual({ status: 'failed', reason: problem, ...IDS });

        expect(h.jobs.failRecording).toHaveBeenCalledWith('work-1', 'upload-1', problem);
        expect(h.api.sendRecordingSound).not.toHaveBeenCalled();
        expect(existsSync(folder)).toBe(false);
    });

    it('acks an upload deleted meanwhile, and retries an outage', async () => {
        const gone = new h.ApiError(404, '{"message":"This recording no longer exists"}');
        h.api.downloadRecording.mockRejectedValue(gone);
        await expect(convert()).resolves.toMatchObject({ reason: 'upload-gone' });

        h.api.downloadRecording.mockRejectedValue(new h.ApiError(503, 'restarting'));
        await expect(convert()).rejects.toThrow('restarting');
        expect(h.jobs.failRecording).not.toHaveBeenCalled();
    });
});
