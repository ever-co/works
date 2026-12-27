import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { config } from '../config';
import { WorkKnowledgeChunkCoordinateRepository } from '../database/repositories/work-knowledge-chunk-coordinate.repository';
import { WorkKnowledgeChunkRepository } from '../database/repositories/work-knowledge-chunk.repository';
import { AiFacadeService, EmbeddingNotConfiguredError } from '../facades/ai.facade';
import { NoProviderError } from '../facades/base.facade';
import {
    VectorStoreFacadeService,
    VectorStoreNotConfiguredError,
} from '../facades/vector-store.facade';
import type { KbEmbedDocumentOutcome, KbEmbedSkipReason } from '../tasks/kb-embed-document.types';
import { redactErrorText } from '../utils/error-text-redaction';
import { chunkMarkdown, type KbChunk } from './kb-chunker';
import { KnowledgeBaseService } from './knowledge-base.service';

/** The bundled vector store, the only one whose chunks lie in the platform's own table. */
const BUILT_IN_VECTOR_STORE_ID = 'pgvector';

/** Who an embedding is recorded for when the document names no creator (agent-written, imported). */
const SYSTEM_USER_ID = 'kb-embed-system';

/**
 * Embeds one Knowledge Base document: reads its text, cuts it, asks the AI
 * provider of the Work for the vectors and stores them. Runs in the API, which
 * holds the tables; the `kb-embed-document` job hands over the two ids.
 *
 * An embedding is paid for, so everything that can say no is asked first: is
 * there a text, can the vector store take it, is this very text stored already
 * (a retry after a lost answer). With a vector store other than the bundled
 * one the last question has no answer, and a retry embeds again.
 *
 * What a retry cannot change is an outcome (`skipped`), what it can is thrown.
 */
@Injectable()
export class KnowledgeBaseEmbedService {
    private readonly logger = new Logger(KnowledgeBaseEmbedService.name);

    constructor(
        private readonly knowledgeBase: KnowledgeBaseService,
        private readonly chunkRepository: WorkKnowledgeChunkRepository,
        private readonly coordinates: WorkKnowledgeChunkCoordinateRepository,
        private readonly vectorStores: VectorStoreFacadeService,
        private readonly aiFacade: AiFacadeService,
    ) {}

    async embedDocument(workId: string, documentId: string): Promise<KbEmbedDocumentOutcome> {
        if (config.demo.isEnabled()) return this.skipped('embeddings-disabled', documentId);

        const document = await this.knowledgeBase.getDocumentBodyForEmbedding(workId, documentId);
        if (!document) return this.skipped('document-not-found', documentId);

        const userId = document.createdById ?? SYSTEM_USER_ID;
        const chunks = chunkMarkdown(document.body ?? '', { maxTokens: 512, overlap: 64 });
        if (chunks.length === 0) {
            await this.knowledgeBase.deleteChunksByDocument({ workId, documentId, userId });
            return this.skipped('empty-body', documentId);
        }

        try {
            const isStored = await this.isStored(workId, documentId, userId, chunks);
            if (isStored) return { status: 'unchanged', chunkCount: chunks.length };

            return await this.embedAndStore(workId, documentId, userId, chunks);
        } catch (error) {
            if (error instanceof VectorStoreNotConfiguredError) {
                return this.skipped('vector-store-not-configured', documentId, error);
            }
            if (error instanceof EmbeddingNotConfiguredError || error instanceof NoProviderError) {
                return this.skipped('embedder-not-configured', documentId, error);
            }
            throw error;
        }
    }

    /** Whether the vector store holds exactly these chunks. Throws when it cannot take any now. */
    private async isStored(
        workId: string,
        documentId: string,
        userId: string,
        chunks: KbChunk[],
    ): Promise<boolean> {
        const store = await this.vectorStores.select({ workId, userId });
        const canStore = await store.isAvailable();
        if (!canStore) {
            throw new Error(
                `The vector store '${store.id}' is not available, nothing was embedded`,
            );
        }
        if (store.id !== BUILT_IN_VECTOR_STORE_ID) return false;

        // Written after the chunks. Without it a later change of the model misses this document.
        const coordinate = await this.coordinates.findByWorkAndDocument(workId, documentId);
        const isRecorded =
            coordinate?.vectorStoreId === store.id && coordinate.chunkCount === chunks.length;
        if (!isRecorded) return false;

        const stored = await this.chunkRepository.findByWorkAndDocument(workId, documentId);
        if (stored.length !== chunks.length) return false;
        return stored.every((row, index) => {
            const hasVector = row.embedding !== null && row.embedding !== undefined;
            return hasVector && row.content === chunks[index].content;
        });
    }

    private async embedAndStore(
        workId: string,
        documentId: string,
        userId: string,
        chunks: KbChunk[],
    ): Promise<KbEmbedDocumentOutcome> {
        const { embeddings, model } = await this.aiFacade.embed(
            { input: chunks.map((chunk) => chunk.content) },
            { workId, userId },
        );
        if (embeddings.length !== chunks.length) {
            throw new Error(
                `The embedder '${model}' answered ${embeddings.length} vectors for ${chunks.length} chunks`,
            );
        }

        await this.knowledgeBase.upsertChunks({
            workId,
            documentId,
            userId,
            chunks: chunks.map((chunk, index) => ({
                id: randomUUID(),
                chunkIndex: chunk.index,
                content: chunk.content,
                // The chunker's own estimate: about four characters per token.
                tokenCount: Math.ceil(chunk.content.length / 4),
                embedding: [...embeddings[index]],
                metadata: {
                    ...(chunk.headingPath ? { headingPath: chunk.headingPath } : {}),
                    charRange: { start: chunk.charStart, end: chunk.charEnd },
                },
            })),
            embeddingModel: model,
            embeddingDims: embeddings[0].length,
        });
        return { status: 'completed', chunkCount: chunks.length, model };
    }

    private skipped(
        reason: KbEmbedSkipReason,
        documentId: string,
        error?: Error,
    ): KbEmbedDocumentOutcome {
        const why = error ? `: ${redactErrorText(error.message)}` : '';
        this.logger.log(`Document ${documentId} not embedded, ${reason}${why}`);
        return { status: 'skipped', reason };
    }
}
