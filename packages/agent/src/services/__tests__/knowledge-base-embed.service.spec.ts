import { Logger } from '@nestjs/common';
import {
    AiFacadeError,
    EmbeddingNotConfiguredError,
    type AiFacadeService,
} from '../../facades/ai.facade';
import { NoProviderError } from '../../facades/base.facade';
import {
    VectorStoreNotConfiguredError,
    type VectorStoreFacadeService,
} from '../../facades/vector-store.facade';
import type { WorkKnowledgeChunkCoordinateRepository } from '../../database/repositories/work-knowledge-chunk-coordinate.repository';
import type { WorkKnowledgeChunkRepository } from '../../database/repositories/work-knowledge-chunk.repository';
import { KnowledgeBaseEmbedService } from '../knowledge-base-embed.service';
import type { KnowledgeBaseService } from '../knowledge-base.service';

/**
 * An embedding is paid for: what these tests hold is when one is asked for and when not. The AI
 * facade is a stub, no provider is ever called.
 */

const WORK_ID = '00000000-0000-4000-8000-000000000001';
const DOCUMENT_ID = '00000000-0000-4000-8000-0000000000aa';
const MARIE = 'user-marie';

const TEXT = [
    '## Espresso',
    'The espresso costs 2.40 euros.',
    '',
    '## Opening hours',
    'Open from 8:00.',
].join('\n');

interface StoredChunk {
    content: string;
    embedding: number[] | null;
}

describe('KnowledgeBaseEmbedService', () => {
    let document: { body: string; createdById: string | null } | null;
    let stored: StoredChunk[];
    let coordinate: { vectorStoreId: string; chunkCount: number } | null;
    let store: {
        id: string;
        isAvailable: jest.Mock;
        vectorCapabilities: { nativeDimensions: number };
    };
    let knowledgeBase: {
        getDocumentBodyForEmbedding: jest.Mock;
        upsertChunks: jest.Mock;
        deleteChunksByDocument: jest.Mock;
    };
    let vectorStores: { select: jest.Mock };
    let aiFacade: { embed: jest.Mock };
    let service: KnowledgeBaseEmbedService;
    const savedDemo = process.env.DEMO;

    beforeEach(() => {
        delete process.env.DEMO;
        document = { body: TEXT, createdById: MARIE };
        stored = [];
        coordinate = null;
        store = {
            id: 'pgvector',
            isAvailable: jest.fn().mockResolvedValue(true),
            vectorCapabilities: { nativeDimensions: 2 },
        };
        knowledgeBase = {
            getDocumentBodyForEmbedding: jest.fn(async (workId: string, documentId: string) => {
                const isOfThisWork = workId === WORK_ID && documentId === DOCUMENT_ID;
                return isOfThisWork ? document : null;
            }),
            upsertChunks: jest.fn(async ({ chunks }: { chunks: StoredChunk[] }) => {
                stored = chunks;
                coordinate = { vectorStoreId: store.id, chunkCount: chunks.length };
                return { written: chunks.length, skipped: 0 };
            }),
            deleteChunksByDocument: jest.fn(async () => {
                stored = [];
            }),
        };
        vectorStores = { select: jest.fn(async () => store) };
        aiFacade = {
            embed: jest.fn(async ({ input }: { input: string[] }) => ({
                model: 'test-embedding',
                embeddings: input.map((text) => [text.length, 1]),
            })),
        };
        service = new KnowledgeBaseEmbedService(
            knowledgeBase as unknown as KnowledgeBaseService,
            {
                findByWorkAndDocument: async () => stored,
            } as unknown as WorkKnowledgeChunkRepository,
            {
                findByWorkAndDocument: async () => coordinate,
            } as unknown as WorkKnowledgeChunkCoordinateRepository,
            vectorStores as unknown as VectorStoreFacadeService,
            aiFacade as unknown as AiFacadeService,
        );
    });

    afterAll(() => {
        if (savedDemo === undefined) delete process.env.DEMO;
        else process.env.DEMO = savedDemo;
    });

    it('embeds a document in one request and stores every chunk with its vector', async () => {
        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'completed', chunkCount: 2, model: 'test-embedding' });
        expect(aiFacade.embed).toHaveBeenCalledTimes(1);
        const [{ input }, who] = aiFacade.embed.mock.calls[0];
        expect(who).toEqual({ workId: WORK_ID, userId: MARIE });
        expect(knowledgeBase.upsertChunks).toHaveBeenCalledWith(
            expect.objectContaining({
                workId: WORK_ID,
                documentId: DOCUMENT_ID,
                userId: MARIE,
                embeddingModel: 'test-embedding',
                embeddingDims: 2,
            }),
        );
        expect(stored.map((chunk) => chunk.content)).toEqual(input);
        expect(stored.map((chunk) => chunk.embedding)).toEqual(
            input.map((text: string) => [text.length, 1]),
        );
        expect(stored).toEqual([
            expect.objectContaining({
                chunkIndex: 0,
                metadata: expect.objectContaining({ headingPath: ['Espresso'] }),
            }),
            expect.objectContaining({
                chunkIndex: 1,
                metadata: expect.objectContaining({ headingPath: ['Opening hours'] }),
            }),
        ]);
    });

    it('pays once: a second run on the same text embeds nothing', async () => {
        await service.embedDocument(WORK_ID, DOCUMENT_ID);

        const again = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(again).toEqual({ status: 'unchanged', chunkCount: 2 });
        expect(aiFacade.embed).toHaveBeenCalledTimes(1);
        expect(knowledgeBase.upsertChunks).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['the text changed', () => (document!.body = TEXT.replace('2.40', '2.60'))],
        ['a section was added', () => (document!.body = `${TEXT}\n\n## Address\nMain street 1.`)],
        ['a stored chunk has no vector', () => (stored[1].embedding = null)],
        ['the API stopped before it recorded the chunks', () => (coordinate = null)],
        ['the record counts other chunks', () => (coordinate!.chunkCount = 1)],
        ['the record names another vector store', () => (coordinate!.vectorStoreId = 'qdrant')],
    ])('embeds again when %s', async (_case, change) => {
        await service.embedDocument(WORK_ID, DOCUMENT_ID);
        change();

        const again = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(again.status).toBe('completed');
        expect(aiFacade.embed).toHaveBeenCalledTimes(2);
    });

    it('does not trust the own table for a vector store that keeps its chunks elsewhere', async () => {
        await service.embedDocument(WORK_ID, DOCUMENT_ID);
        store.id = 'qdrant';

        const again = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(again.status).toBe('completed');
        expect(aiFacade.embed).toHaveBeenCalledTimes(2);
    });

    it('fails without paying while an outside vector store is down', async () => {
        store.id = 'qdrant';
        store.isAvailable.mockResolvedValue(false);

        await expect(service.embedDocument(WORK_ID, DOCUMENT_ID)).rejects.toThrow(
            "The vector store 'qdrant' is not available, nothing was embedded",
        );
        expect(aiFacade.embed).not.toHaveBeenCalled();
    });

    it('skips without paying when the database lacks pgvector', async () => {
        store.isAvailable.mockResolvedValue(false);

        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'skipped', reason: 'vector-store-not-configured' });
        expect(aiFacade.embed).not.toHaveBeenCalled();
    });

    it('skips when the model makes vectors of a size the store refuses', async () => {
        store.vectorCapabilities.nativeDimensions = 1536;

        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'skipped', reason: 'vector-size-not-supported' });
        expect(knowledgeBase.upsertChunks).not.toHaveBeenCalled();
    });

    it('stores vectors of any size where the store takes any', async () => {
        store.id = 'qdrant';
        store.vectorCapabilities.nativeDimensions = 0;

        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome.status).toBe('completed');
    });

    it('answers for a document of another Work as for one that is gone', async () => {
        const otherWork = '00000000-0000-4000-8000-000000000002';

        const outcome = await service.embedDocument(otherWork, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'skipped', reason: 'document-not-found' });
        expect(aiFacade.embed).not.toHaveBeenCalled();
    });

    it('removes the chunks of the earlier text when the document was emptied', async () => {
        await service.embedDocument(WORK_ID, DOCUMENT_ID);
        document!.body = '  \n ';

        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'skipped', reason: 'empty-body' });
        expect(stored).toEqual([]);
        expect(aiFacade.embed).toHaveBeenCalledTimes(1);
    });

    it('creates no embeddings on a demo instance and leaves the stored chunks', async () => {
        await service.embedDocument(WORK_ID, DOCUMENT_ID);
        document!.body = 'Another text.';
        process.env.DEMO = 'true';

        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'skipped', reason: 'embeddings-disabled' });
        expect(aiFacade.embed).toHaveBeenCalledTimes(1);
        expect(stored).toHaveLength(2);
    });

    it.each([
        ['the provider creates none', new EmbeddingNotConfiguredError('no embedding model')],
        ['no provider is set', new NoProviderError('ai-provider')],
    ])('skips when nothing can embed: %s', async (_case, refusal) => {
        aiFacade.embed.mockRejectedValue(refusal);

        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'skipped', reason: 'embedder-not-configured' });
        expect(knowledgeBase.upsertChunks).not.toHaveBeenCalled();
    });

    it('keeps a key the provider echoes out of the log', async () => {
        const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
        aiFacade.embed.mockRejectedValue(
            new EmbeddingNotConfiguredError('no embeddings for the key sk-proj-****wxyz'),
        );

        await service.embedDocument(WORK_ID, DOCUMENT_ID);

        const written = log.mock.calls.flat().join('\n');
        log.mockRestore();
        expect(written).toContain('no embeddings for the key');
        expect(written).not.toContain('sk-proj');
        expect(written).not.toContain('wxyz');
    });

    it('skips when no vector store is installed', async () => {
        vectorStores.select.mockRejectedValue(new VectorStoreNotConfiguredError('none installed'));

        const outcome = await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(outcome).toEqual({ status: 'skipped', reason: 'vector-store-not-configured' });
        expect(aiFacade.embed).not.toHaveBeenCalled();
    });

    it('lets an outage of the provider through, so the run is tried again', async () => {
        const outage = new AiFacadeError('Embedding call failed: 503', 'embed', 'openai');
        aiFacade.embed.mockRejectedValue(outage);

        await expect(service.embedDocument(WORK_ID, DOCUMENT_ID)).rejects.toBe(outage);
        expect(knowledgeBase.upsertChunks).not.toHaveBeenCalled();
    });

    it('stores nothing when the vectors do not match the chunks', async () => {
        aiFacade.embed.mockResolvedValue({ model: 'test-embedding', embeddings: [[0.1, 0.2]] });

        await expect(service.embedDocument(WORK_ID, DOCUMENT_ID)).rejects.toThrow(
            "The embedder 'test-embedding' answered 1 vectors for 2 chunks",
        );
        expect(knowledgeBase.upsertChunks).not.toHaveBeenCalled();
    });

    it('records the embedding of an agent-written document for the system', async () => {
        document!.createdById = null;

        await service.embedDocument(WORK_ID, DOCUMENT_ID);

        expect(aiFacade.embed.mock.calls[0][1]).toEqual({
            workId: WORK_ID,
            userId: 'kb-embed-system',
        });
    });
});
