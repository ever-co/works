import { Test } from '@nestjs/testing';
import { KnowledgeBaseBufferExtractorService } from './knowledge-base-buffer-extractor.service';
import { KB_STORAGE_PLUGIN, KnowledgeBaseService } from './knowledge-base.service';
import { WorkOwnershipService } from './work-ownership.service';
import { WorkKnowledgeCitationRepository } from '../database/repositories/work-knowledge-citation.repository';
import { WorkKnowledgeDocumentRepository } from '../database/repositories/work-knowledge-document.repository';
import { WorkKnowledgeTagRepository } from '../database/repositories/work-knowledge-tag.repository';
import { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import { KB_TRANSCRIBE_DISPATCHER } from '../tasks/kb-transcribe-dispatcher';

const UNKNOWN = 'application/octet-stream';
const ODS = 'application/vnd.oasis.opendocument.spreadsheet';

/** Files the browser sends without a type, and rows from before their type had a reader. */
describe('KnowledgeBaseService: files read by their ending', () => {
    let row: Record<string, unknown>;
    let service: KnowledgeBaseService;
    const transcribe = { dispatchKbTranscribe: jest.fn(), isEnabled: jest.fn() };
    const uploads = {
        findBySha256: async () => null,
        findById: async () => ({ ...row }),
        create: async (data: object) => {
            row = { id: 'upload-1', extractedDocumentId: null, ...data };
            return { ...row };
        },
        update: async (_id: string, patch: object) => {
            row = { ...row, ...patch };
            return { ...row };
        },
        listPaged: jest.fn(),
    };
    const storage = {
        providerName: 'local-fs',
        putObject: async () => ({ key: 'kb-originals/a' }),
        getObject: jest.fn(),
    };

    beforeEach(async () => {
        jest.resetAllMocks();
        const document = {
            id: 'document-1',
            path: 'freeform/prices.md',
            title: 'prices',
            kbDocumentClass: 'freeform',
            metadata: null,
            createdAt: new Date('2026-06-01T00:00:00Z'),
            updatedAt: new Date('2026-06-01T00:00:00Z'),
        };
        const documents = {
            create: async () => document,
            findById: async () => document,
            pathExists: async () => false,
            findPathNestingClash: async () => null,
            findPathsWithStem: async (): Promise<string[]> => [],
            findExistingPath: async () => null,
        };
        const access = { ensureCanEdit: async () => ({ role: 'owner' }), ensureCanView: jest.fn() };
        const module = await Test.createTestingModule({
            providers: [
                KnowledgeBaseService,
                KnowledgeBaseBufferExtractorService,
                { provide: WorkKnowledgeDocumentRepository, useValue: documents },
                { provide: WorkKnowledgeUploadRepository, useValue: uploads },
                { provide: WorkKnowledgeTagRepository, useValue: { upsertBySlug: jest.fn() } },
                { provide: WorkKnowledgeCitationRepository, useValue: {} },
                { provide: WorkOwnershipService, useValue: access },
                { provide: KB_STORAGE_PLUGIN, useValue: storage },
                { provide: KB_TRANSCRIBE_DISPATCHER, useValue: transcribe },
            ],
        }).compile();
        service = module.get(KnowledgeBaseService);
    });

    it('reads a file sent without a type, and keeps the type that was found', async () => {
        const buffer = Buffer.from('coffee: 2.40');
        const { upload, document } = await service.createUpload({
            workId: 'work-1',
            userId: 'user-1',
            file: { buffer, originalFilename: 'prices.yaml', mimeType: UNKNOWN, size: 12 },
        });

        expect(upload).toMatchObject({
            mimeType: 'application/yaml',
            extractionStatus: 'succeeded',
        });
        expect(document?.id).toBe('document-1');
    });

    it('reads a file on Retry that had no reader when it was uploaded', async () => {
        row = {
            id: 'upload-1',
            originalFilename: 'prices.json',
            mimeType: UNKNOWN,
            extractionStatus: 'skipped',
        };
        storage.getObject.mockResolvedValue({ buffer: Buffer.from('{}'), mimeType: UNKNOWN });

        const { upload } = await service.retryUploadExtraction('work-1', 'upload-1', 'user-1');

        expect(upload).toMatchObject({
            mimeType: 'application/json',
            extractionStatus: 'succeeded',
            canBeRead: true,
        });
    });

    it('says for every row whether a retry can read it', async () => {
        const items = [
            { originalFilename: 'prices.ods', mimeType: ODS },
            { originalFilename: 'prices.ods', mimeType: UNKNOWN },
            { originalFilename: 'photo.png', mimeType: 'image/png' },
            { originalFilename: 'call.mp3', mimeType: 'audio/mpeg' },
        ];
        uploads.listPaged.mockImplementation(async () => ({
            items: items.map((item) => ({ ...item })),
            total: 4,
        }));
        const readable = async () => {
            const { items: rows } = await service.listUploads('work-1', 'user-1');
            return (rows as { canBeRead?: boolean }[]).map(({ canBeRead }) => canBeRead);
        };

        transcribe.isEnabled.mockReturnValue(false);
        await expect(readable()).resolves.toEqual([true, true, false, false]);
        transcribe.isEnabled.mockReturnValue(true);
        await expect(readable()).resolves.toEqual([true, true, false, true]);
    });
});
