jest.mock('@ever-works/agent/cache', () => ({
    CACHE_MANAGER: 'CACHE_MANAGER',
    DistributedTaskLockService: class DistributedTaskLockService {},
}));
jest.mock('@ever-works/agent/services', () => ({
    KnowledgeBaseEmbedService: class KnowledgeBaseEmbedService {},
    KnowledgeBaseRecordingService: class KnowledgeBaseRecordingService {},
    KnowledgeBaseReembedService: class KnowledgeBaseReembedService {},
    RECORDING_PROBLEM_TEXT: { failed: 'The recording could not be turned into text.' },
}));

import type { KbRecordingProblem } from '@ever-works/contracts';
import type {
    KnowledgeBaseEmbedService,
    KnowledgeBaseRecordingService,
    KnowledgeBaseReembedService,
} from '@ever-works/agent/services';
import type { BackgroundCall, BackgroundCallService } from './background-call.service';
import { KnowledgeBaseJobsService } from './knowledge-base-jobs.service';

describe('KnowledgeBaseJobsService', () => {
    let asked: BackgroundCall<unknown>[];
    let embedDocument: jest.Mock;
    let reembedWork: jest.Mock;
    let recordings: { transcribe: jest.Mock; fail: jest.Mock };
    let jobs: KnowledgeBaseJobsService;

    beforeEach(() => {
        asked = [];
        embedDocument = jest.fn().mockResolvedValue({ status: 'unchanged', chunkCount: 3 });
        reembedWork = jest.fn().mockResolvedValue({ documentsReembedded: 2 });
        recordings = {
            transcribe: jest.fn().mockResolvedValue({ status: 'completed' }),
            fail: jest.fn().mockResolvedValue(undefined),
        };
        const calls = {
            ask: async (call: BackgroundCall<unknown>) => {
                asked.push(call);
                return { status: 'done', result: await call.run() };
            },
        };
        jobs = new KnowledgeBaseJobsService(
            calls as unknown as BackgroundCallService,
            { embedDocument } as unknown as KnowledgeBaseEmbedService,
            { reembedWork } as unknown as KnowledgeBaseReembedService,
            recordings as unknown as KnowledgeBaseRecordingService,
        );
    });

    it('embeds the document of the Work named, one run per document at a time', async () => {
        const state = await jobs.embedDocument('work-coffee', 'doc-menu', 'attempt-1');

        expect(state).toEqual({ status: 'done', result: { status: 'unchanged', chunkCount: 3 } });
        expect(embedDocument).toHaveBeenCalledWith('work-coffee', 'doc-menu');
        expect(asked).toEqual([
            expect.objectContaining({
                callId: 'attempt-1',
                lockKey: 'kb-embed:work-coffee:doc-menu',
            }),
        ]);
    });

    it.each([
        ['workId', [undefined, 'doc-menu', 'attempt-1']],
        ['workId', ['', 'doc-menu', 'attempt-1']],
        ['workId', [{ id: 'work-coffee' }, 'doc-menu', 'attempt-1']],
        ['documentId', ['work-coffee', undefined, 'attempt-1']],
        ['documentId', ['work-coffee', null, 'attempt-1']],
        ['callId', ['work-coffee', 'doc-menu', undefined]],
    ])('refuses a call without its %s: %p', async (name, args) => {
        const [workId, documentId, callId] = args as [string, string, string];

        await expect(jobs.embedDocument(workId, documentId, callId)).rejects.toThrow(
            `Missing ${name}`,
        );
        expect(embedDocument).not.toHaveBeenCalled();
    });

    const MODELS = { previousModel: 'small', newModel: 'large', newDims: 3072 };

    it('embeds the documents of a Work anew, one run per Work at a time', async () => {
        const state = await jobs.reembedWork('work-coffee', MODELS, 'attempt-1');

        expect(state).toEqual({ status: 'done', result: { documentsReembedded: 2 } });
        expect(reembedWork).toHaveBeenCalledWith({ workId: 'work-coffee', ...MODELS });
        expect(asked).toEqual([
            expect.objectContaining({ callId: 'attempt-1', lockKey: 'kb-reembed:work-coffee' }),
        ]);
    });

    it.each([
        ['workId', [undefined, MODELS, 'attempt-1']],
        ['newModel', ['work-coffee', undefined, 'attempt-1']],
        ['newModel', ['work-coffee', { ...MODELS, newModel: '' }, 'attempt-1']],
        ['newDims', ['work-coffee', { ...MODELS, newDims: undefined }, 'attempt-1']],
        ['newDims', ['work-coffee', { ...MODELS, newDims: 0 }, 'attempt-1']],
        ['callId', ['work-coffee', MODELS, undefined]],
    ])('refuses to embed anew without its %s: %p', async (name, args) => {
        const [workId, models, callId] = args as [string, typeof MODELS, string];

        await expect(jobs.reembedWork(workId, models, callId)).rejects.toThrow(`Missing ${name}`);
        expect(reembedWork).not.toHaveBeenCalled();
    });

    it('turns the recording of the Work named into text, one run per recording', async () => {
        const state = await jobs.transcribeRecording('work-coffee', 'upload-call', 'attempt-1');

        expect(state).toEqual({ status: 'done', result: { status: 'completed' } });
        expect(recordings.transcribe).toHaveBeenCalledWith('work-coffee', 'upload-call');
        expect(asked).toEqual([
            expect.objectContaining({
                callId: 'attempt-1',
                lockKey: 'kb-transcribe:work-coffee:upload-call',
            }),
        ]);
    });

    it('settles a recording only with a problem the row can explain', async () => {
        await jobs.failRecording('work-coffee', 'upload-call', 'failed');
        expect(recordings.fail).toHaveBeenCalledWith('work-coffee', 'upload-call', 'failed');

        recordings.fail.mockClear();
        const unknown = 'toString' as KbRecordingProblem;
        await expect(jobs.failRecording('work-coffee', 'upload-call', unknown)).rejects.toThrow(
            'Unknown problem',
        );
        await expect(jobs.failRecording('', 'upload-call', 'failed')).rejects.toThrow(
            'Missing workId',
        );
        expect(recordings.fail).not.toHaveBeenCalled();
    });
});
