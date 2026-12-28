import type { KbRecordingProblem } from '@ever-works/contracts';
import type { KbRecordingOutcome } from '../services/knowledge-base-recording.service';
import type { KbReembedResult } from '../services/knowledge-base-reembed.service';
import type { KbEmbedDocumentOutcome } from './kb-embed-document.types';
import type { KbReembedWorkPayload } from './kb-reembed-work.types';

/** The models a re-embedding goes from and to. */
export type KbReembedModels = Pick<KbReembedWorkPayload, 'previousModel' | 'newModel' | 'newDims'>;

/**
 * The answer to a call whose work goes on in the API after the answer. The
 * worker asks again with the same call id until it is no longer `running`.
 */
export type BackgroundCallState<T> =
    | { readonly status: 'running' }
    | { readonly status: 'done'; readonly result: T }
    | { readonly status: 'failed'; readonly message: string };

/**
 * The Knowledge Base work a job worker asks the API for, because only the API
 * holds the documents and the chunks. Ids go in and an outcome comes back,
 * never a text or a vector.
 *
 * `callId` names one attempt of one job run. The first ask starts the work, the
 * next ones look how it stands, and a new attempt brings a new id.
 */
export interface KnowledgeBaseJobs {
    embedDocument(
        workId: string,
        documentId: string,
        callId: string,
    ): Promise<BackgroundCallState<KbEmbedDocumentOutcome>>;

    reembedWork(
        workId: string,
        models: KbReembedModels,
        callId: string,
    ): Promise<BackgroundCallState<KbReembedResult>>;

    /** Turns the recording of an upload into a document. The API reads which file to send from the upload. */
    transcribeRecording(
        workId: string,
        uploadId: string,
        callId: string,
    ): Promise<BackgroundCallState<KbRecordingOutcome>>;

    /** No further try is made: the upload's row says why there is no text. */
    failRecording(workId: string, uploadId: string, problem: KbRecordingProblem): Promise<void>;
}
