import { BadRequestException, Injectable } from '@nestjs/common';
import {
    KnowledgeBaseEmbedService,
    KnowledgeBaseRecordingService,
    KnowledgeBaseReembedService,
    RECORDING_PROBLEM_TEXT,
    type KbRecordingOutcome,
    type KbReembedResult,
} from '@ever-works/agent/services';
import type {
    BackgroundCallState,
    KbEmbedDocumentOutcome,
    KbReembedModels,
    KnowledgeBaseJobs,
} from '@ever-works/agent/tasks';
import type { KbRecordingProblem } from '@ever-works/contracts';
import { BackgroundCallService } from './background-call.service';

/**
 * The `KnowledgeBaseJobs` remote target: every public method is callable by the
 * job worker. A document is looked up within the Work named, and a lookup
 * without an id would match others, so a missing one is refused.
 */
@Injectable()
export class KnowledgeBaseJobsService implements KnowledgeBaseJobs {
    constructor(
        private readonly calls: BackgroundCallService,
        private readonly embeddings: KnowledgeBaseEmbedService,
        private readonly reembeddings: KnowledgeBaseReembedService,
        private readonly recordings: KnowledgeBaseRecordingService,
    ) {}

    async embedDocument(
        workId: string,
        documentId: string,
        callId: string,
    ): Promise<BackgroundCallState<KbEmbedDocumentOutcome>> {
        requireId(workId, 'workId');
        requireId(documentId, 'documentId');
        requireId(callId, 'callId');

        return this.calls.ask({
            callId,
            lockKey: `kb-embed:${workId}:${documentId}`,
            run: () => this.embeddings.embedDocument(workId, documentId),
        });
    }

    async reembedWork(
        workId: string,
        models: KbReembedModels,
        callId: string,
    ): Promise<BackgroundCallState<KbReembedResult>> {
        requireId(workId, 'workId');
        requireId(models?.newModel, 'newModel');
        requireSize(models.newDims, 'newDims');
        requireId(callId, 'callId');
        const { previousModel, newModel, newDims } = models;

        return this.calls.ask({
            callId,
            lockKey: `kb-reembed:${workId}`,
            run: () => this.reembeddings.reembedWork({ workId, previousModel, newModel, newDims }),
        });
    }

    async transcribeRecording(
        workId: string,
        uploadId: string,
        callId: string,
    ): Promise<BackgroundCallState<KbRecordingOutcome>> {
        requireId(workId, 'workId');
        requireId(uploadId, 'uploadId');
        requireId(callId, 'callId');

        return this.calls.ask({
            callId,
            lockKey: `kb-transcribe:${workId}:${uploadId}`,
            run: () => this.recordings.transcribe(workId, uploadId),
        });
    }

    async failRecording(
        workId: string,
        uploadId: string,
        problem: KbRecordingProblem,
    ): Promise<void> {
        requireId(workId, 'workId');
        requireId(uploadId, 'uploadId');
        const isKnown = Object.hasOwn(RECORDING_PROBLEM_TEXT, problem);
        if (!isKnown) throw new BadRequestException('Unknown problem');

        await this.recordings.fail(workId, uploadId, problem);
    }
}

/** An absent value would widen a lookup, or re-embed what is up to date. */
function requireId(value: unknown, name: string): void {
    const isNamed = typeof value === 'string' && value.length > 0;
    if (!isNamed) throw new BadRequestException(`Missing ${name}`);
}

/** The size is stored after the embedding is paid for, so a missing one is refused before. */
function requireSize(value: unknown, name: string): void {
    const isSize = Number.isInteger(value) && Number(value) > 0;
    if (!isSize) throw new BadRequestException(`Missing ${name}`);
}
