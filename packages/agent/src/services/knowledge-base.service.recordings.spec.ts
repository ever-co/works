import { Test } from '@nestjs/testing';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { WorkKnowledgeCitationRepository } from '../database/repositories/work-knowledge-citation.repository';
import { WorkKnowledgeDocumentRepository } from '../database/repositories/work-knowledge-document.repository';
import { WorkKnowledgeTagRepository } from '../database/repositories/work-knowledge-tag.repository';
import { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import { ActivityActionType } from '../entities/activity-log.types';
import { KbUploadExtractionStatus } from '../entities/kb-types';
import type { WorkKnowledgeUpload } from '../entities/work-knowledge-upload.entity';
import { KB_NORMALIZE_MEDIA_DISPATCHER } from '../tasks/kb-normalize-media-dispatcher';
import { KB_TRANSCRIBE_DISPATCHER } from '../tasks/kb-transcribe-dispatcher';
import { KB_STORAGE_PLUGIN, KnowledgeBaseService } from './knowledge-base.service';
import { WorkOwnershipService } from './work-ownership.service';

const WORK_ID = 'work-1';
const USER_ID = 'user-1';

/** One upload row and one document row kept in memory, so the end state is what a person would see. */
describe('KnowledgeBaseService: a recording becomes text', () => {
    let row: WorkKnowledgeUpload | null;
    let service: KnowledgeBaseService;
    const uploads = {
        findBySha256: jest.fn(),
        findById: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    };
    const documents = {
        findById: jest.fn(),
        create: jest.fn(),
        pathExists: jest.fn(),
        findPathNestingClash: jest.fn(),
        findPathsWithStem: jest.fn(),
        findExistingPath: jest.fn(),
    };
    const storage = { providerName: 'local-fs', putObject: jest.fn(), getObject: jest.fn() };
    const activityLog = { log: jest.fn() };
    const normalize = { dispatchKbNormalizeMedia: jest.fn() };
    const transcribe = { dispatchKbTranscribe: jest.fn() };

    beforeEach(async () => {
        jest.resetAllMocks();
        row = null;
        uploads.findBySha256.mockResolvedValue(null);
        uploads.create.mockImplementation(async (data) => {
            row = { id: 'upload-1', metadata: null, ...data };
            return { ...row };
        });
        uploads.update.mockImplementation(async (_id, patch) => {
            row = { ...row, ...patch } as WorkKnowledgeUpload;
            return { ...row };
        });
        uploads.findById.mockImplementation(async () => row && { ...row });
        const player = {
            id: 'player-1',
            workId: WORK_ID,
            path: 'freeform/call.md',
            title: 'call',
            kbDocumentClass: 'freeform',
            metadata: null,
            createdAt: new Date('2026-06-01T00:00:00Z'),
            updatedAt: new Date('2026-06-01T00:00:00Z'),
        };
        documents.create.mockResolvedValue(player);
        documents.findById.mockResolvedValue(player);
        documents.pathExists.mockResolvedValue(false);
        documents.findPathNestingClash.mockResolvedValue(null);
        documents.findPathsWithStem.mockResolvedValue([]);
        documents.findExistingPath.mockResolvedValue(null);
        storage.putObject.mockResolvedValue({ key: 'kb-originals/freeform/abc' });
        normalize.dispatchKbNormalizeMedia.mockResolvedValue('run-1');
        transcribe.dispatchKbTranscribe.mockResolvedValue('run-2');

        const module = await Test.createTestingModule({
            providers: [
                KnowledgeBaseService,
                { provide: WorkKnowledgeDocumentRepository, useValue: documents },
                { provide: WorkKnowledgeUploadRepository, useValue: uploads },
                { provide: WorkKnowledgeTagRepository, useValue: { upsertBySlug: jest.fn() } },
                { provide: WorkKnowledgeCitationRepository, useValue: {} },
                {
                    provide: WorkOwnershipService,
                    useValue: { ensureCanEdit: async () => ({ role: 'owner' }) },
                },
                { provide: KB_STORAGE_PLUGIN, useValue: storage },
                { provide: ActivityLogService, useValue: activityLog },
                { provide: KB_NORMALIZE_MEDIA_DISPATCHER, useValue: normalize },
                { provide: KB_TRANSCRIBE_DISPATCHER, useValue: transcribe },
            ],
        }).compile();
        service = module.get(KnowledgeBaseService);
    });

    function upload(originalFilename: string, mimeType: string) {
        const buffer = Buffer.from('sound');
        return service.createUpload({
            workId: WORK_ID,
            userId: USER_ID,
            file: { buffer, originalFilename, mimeType, size: buffer.length },
        });
    }

    it('transcribes an MP3 as it is, the row waiting and the player there', async () => {
        const result = await upload('call.mp3', 'audio/mpeg');

        expect(transcribe.dispatchKbTranscribe).toHaveBeenCalledWith({
            workId: WORK_ID,
            uploadId: 'upload-1',
            sourceStoragePath: 'kb-originals/freeform/abc',
            sourceMimeType: 'audio/mpeg',
            providerId: null,
            credentialVersion: null,
        });
        expect(normalize.dispatchKbNormalizeMedia).not.toHaveBeenCalled();
        expect(result.upload.extractionStatus).toBe(KbUploadExtractionStatus.RUNNING);
        expect(result.document?.id).toBe('player-1');
    });

    it('converts a MOV first', async () => {
        const result = await upload('call.mov', 'video/quicktime');

        expect(normalize.dispatchKbNormalizeMedia).toHaveBeenCalledWith(
            expect.objectContaining({ uploadId: 'upload-1', mediaKind: 'video' }),
        );
        expect(transcribe.dispatchKbTranscribe).not.toHaveBeenCalled();
        expect(result.upload.extractionStatus).toBe(KbUploadExtractionStatus.RUNNING);
    });

    it.each([
        ['no job runtime runs', async () => null],
        [
            'the queue is down',
            async () => {
                throw new Error('queue down');
            },
        ],
    ])('is "not extractable" as before when %s', async (_case, dispatch) => {
        transcribe.dispatchKbTranscribe.mockImplementation(dispatch);

        const result = await upload('call.mp3', 'audio/mpeg');

        expect(result.upload.extractionStatus).toBe(KbUploadExtractionStatus.SKIPPED);
        expect(result.document?.id).toBe('player-1');
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({
                actionType: ActivityActionType.KB_UPLOAD_EXTRACTION_SKIPPED,
            }),
        );
    });

    it('starts the job again on Retry, from the converted sound when there is one', async () => {
        await upload('call.mov', 'video/quicktime');
        row = {
            ...row,
            extractionStatus: KbUploadExtractionStatus.FAILED,
            metadata: {
                normalizedStoragePath: 'kb-originals/normalized/def.mp3',
                normalizedMimeType: 'audio/mpeg',
                normalizedBytes: 5,
            },
        } as WorkKnowledgeUpload;
        normalize.dispatchKbNormalizeMedia.mockClear();
        storage.getObject.mockResolvedValue({
            buffer: Buffer.from('picture and sound'),
            mimeType: 'application/octet-stream',
        });

        const result = await service.retryUploadExtraction(WORK_ID, 'upload-1', USER_ID);

        expect(normalize.dispatchKbNormalizeMedia).not.toHaveBeenCalled();
        expect(transcribe.dispatchKbTranscribe).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceStoragePath: 'kb-originals/normalized/def.mp3',
                sourceMimeType: 'audio/mpeg',
            }),
        );
        expect(result.upload.extractionStatus).toBe(KbUploadExtractionStatus.RUNNING);
        expect(documents.create).toHaveBeenCalledTimes(1);
    });
});
