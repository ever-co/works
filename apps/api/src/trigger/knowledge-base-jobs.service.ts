import { BadRequestException, Injectable } from '@nestjs/common';
import { KnowledgeBaseEmbedService } from '@ever-works/agent/services';
import type {
    BackgroundCallState,
    KbEmbedDocumentOutcome,
    KnowledgeBaseJobs,
} from '@ever-works/agent/tasks';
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
}

function requireId(value: unknown, name: string): void {
    const isNamed = typeof value === 'string' && value.length > 0;
    if (!isNamed) throw new BadRequestException(`Missing ${name}`);
}
