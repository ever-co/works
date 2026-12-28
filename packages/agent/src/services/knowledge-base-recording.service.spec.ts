import type { ActivityLogService } from '../activity-log/activity-log.service';
import type { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import { DemoFeatureDisabledError } from '../demo';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { KbUploadExtractionStatus } from '../entities/kb-types';
import type { WorkKnowledgeUpload } from '../entities/work-knowledge-upload.entity';
import { AiFacadeError, TranscriptionNotConfiguredError } from '../facades/ai.facade';
import { RECORDING_MAX_BYTES } from './kb-recording';
import { KnowledgeBaseRecordingService } from './knowledge-base-recording.service';
import {
    NoSpeechHeardError,
    type KnowledgeBaseTranscribeService,
} from './knowledge-base-transcribe.service';

const WORK_ID = 'work-1';
const UPLOAD_ID = 'upload-1';

function recording(overrides: Partial<WorkKnowledgeUpload> = {}): WorkKnowledgeUpload {
    return {
        id: UPLOAD_ID,
        workId: WORK_ID,
        storagePath: 'kb-originals/freeform/abc.mp3',
        originalFilename: 'call.mp3',
        mimeType: 'audio/mpeg',
        fileSize: 1024,
        extractionStatus: KbUploadExtractionStatus.RUNNING,
        uploadedById: 'user-1',
        metadata: null,
        ...overrides,
    } as WorkKnowledgeUpload;
}

describe('KnowledgeBaseRecordingService', () => {
    const uploads = { findById: jest.fn(), updateById: jest.fn() };
    const transcriptions = { transcribeUpload: jest.fn() };
    const activityLog = { log: jest.fn() };
    let service: KnowledgeBaseRecordingService;

    beforeEach(() => {
        jest.resetAllMocks();
        uploads.findById.mockResolvedValue(recording());
        transcriptions.transcribeUpload.mockResolvedValue({
            documentId: 'doc-1',
            providerId: 'whisper-1',
            durationSeconds: 60,
            tokensUsed: 0,
        });
        service = new KnowledgeBaseRecordingService(
            uploads as unknown as WorkKnowledgeUploadRepository,
            transcriptions as unknown as KnowledgeBaseTranscribeService,
            activityLog as unknown as ActivityLogService,
        );
    });

    it('settles the row as succeeded once the transcript is there', async () => {
        const failedBefore = { recordingProblem: 'no-provider', originalSha256: 'a' };
        uploads.findById.mockResolvedValue(recording({ metadata: failedBefore }));

        const outcome = await service.transcribe(WORK_ID, UPLOAD_ID);

        expect(outcome).toMatchObject({ status: 'completed', documentId: 'doc-1' });
        expect(transcriptions.transcribeUpload).toHaveBeenCalledWith({
            workId: WORK_ID,
            uploadId: UPLOAD_ID,
            sourceStoragePath: 'kb-originals/freeform/abc.mp3',
            sourceMimeType: 'audio/mpeg',
        });
        expect(uploads.updateById).toHaveBeenCalledWith(WORK_ID, UPLOAD_ID, {
            extractionStatus: KbUploadExtractionStatus.SUCCEEDED,
            extractionFinishedAt: expect.any(Date),
            extractionError: null,
            metadata: { originalSha256: 'a' },
        });
        expect(activityLog.log).not.toHaveBeenCalled();
    });

    it.each([
        ['no plugin transcribes', new TranscriptionNotConfiguredError('none'), 'no-provider'],
        [
            'the provider has no key',
            new AiFacadeError('Transcribe call failed: OpenAI apiKey is required', 'transcribe'),
            'no-provider',
        ],
        ['nobody speaks in it', new NoSpeechHeardError(), 'no-speech'],
    ])('says why on the row and in the Activity when %s', async (_case, error, problem) => {
        transcriptions.transcribeUpload.mockRejectedValue(error);

        const outcome = await service.transcribe(WORK_ID, UPLOAD_ID);

        expect(outcome).toEqual({ status: 'failed', reason: problem });
        expect(uploads.updateById).toHaveBeenCalledWith(
            WORK_ID,
            UPLOAD_ID,
            expect.objectContaining({
                extractionStatus: KbUploadExtractionStatus.FAILED,
                extractionError: expect.any(String),
                metadata: { recordingProblem: problem },
            }),
        );
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({
                actionType: ActivityActionType.KB_UPLOAD_TRANSCRIPTION_FAILED,
                status: ActivityStatus.FAILED,
                summary: expect.stringContaining('call.mp3'),
            }),
        );
    });

    it('refuses more bytes than one transcription takes before a provider is asked', async () => {
        const fileSize = RECORDING_MAX_BYTES + 1;
        uploads.findById.mockResolvedValue(recording({ fileSize }));

        const outcome = await service.transcribe(WORK_ID, UPLOAD_ID);

        expect(outcome).toEqual({ status: 'failed', reason: 'too-large' });
        expect(transcriptions.transcribeUpload).not.toHaveBeenCalled();
    });

    it('lets the job try again after an outage, the row still waiting', async () => {
        transcriptions.transcribeUpload.mockRejectedValue(new Error('provider 502'));

        await expect(service.transcribe(WORK_ID, UPLOAD_ID)).rejects.toThrow('provider 502');

        expect(uploads.updateById).not.toHaveBeenCalled();
    });

    it('acks the refusal of a demo and a deleted upload', async () => {
        transcriptions.transcribeUpload.mockRejectedValue(
            new DemoFeatureDisabledError('transcription'),
        );
        await expect(service.transcribe(WORK_ID, UPLOAD_ID)).resolves.toEqual({
            status: 'skipped',
            reason: 'transcription-disabled',
        });

        uploads.findById.mockResolvedValue(null);
        await expect(service.transcribe(WORK_ID, UPLOAD_ID)).resolves.toEqual({
            status: 'skipped',
            reason: 'upload-gone',
        });
        expect(uploads.updateById).not.toHaveBeenCalled();
    });

    it('fails a waiting row, and leaves a settled one alone', async () => {
        await service.fail(WORK_ID, UPLOAD_ID, 'no-sound');
        expect(uploads.updateById).toHaveBeenCalledTimes(1);

        uploads.findById.mockResolvedValue(
            recording({ extractionStatus: KbUploadExtractionStatus.SUCCEEDED }),
        );
        await service.fail(WORK_ID, UPLOAD_ID, 'failed');
        expect(uploads.updateById).toHaveBeenCalledTimes(1);
    });
});
