import { Injectable, Logger, Optional } from '@nestjs/common';
import type { KbRecordingProblem } from '@ever-works/contracts';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { WorkKnowledgeUploadRepository } from '../database/repositories/work-knowledge-upload.repository';
import { DemoFeatureDisabledError } from '../demo';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { KbUploadExtractionStatus } from '../entities/kb-types';
import type { WorkKnowledgeUpload } from '../entities/work-knowledge-upload.entity';
import { TranscriptionNotConfiguredError } from '../facades/ai.facade';
import { NoProviderError, ProviderNotFoundError } from '../facades/base.facade';
import {
    RECORDING_MAX_BYTES,
    RECORDING_PROBLEM_TEXT,
    recordingSourceOf,
    withoutRecordingProblem,
} from './kb-recording';
import {
    KnowledgeBaseTranscribeService,
    NoSpeechHeardError,
    type KbTranscribeResult,
} from './knowledge-base-transcribe.service';

/** Why a recording got no text although nothing failed. */
export type KbRecordingSkipReason = 'upload-gone' | 'transcription-disabled';

/**
 * How one try to turn a recording into text ended. `failed` is final: the row
 * says why, and only a person's change and a Retry help. What another try may
 * solve is thrown instead.
 */
export type KbRecordingOutcome =
    | ({ readonly status: 'completed' } & KbTranscribeResult)
    | { readonly status: 'skipped'; readonly reason: KbRecordingSkipReason }
    | { readonly status: 'failed'; readonly reason: KbRecordingProblem };

/** Providers name the missing key in their own words; none of them is asked before it is there. */
const MISSING_KEY = /api\s?key is (required|missing|not configured)/i;

/**
 * The state of a recording's row while it becomes text: running until the
 * transcript is there, or failed with a reason a person can act on.
 */
@Injectable()
export class KnowledgeBaseRecordingService {
    private readonly logger = new Logger(KnowledgeBaseRecordingService.name);

    constructor(
        private readonly uploads: WorkKnowledgeUploadRepository,
        private readonly transcriptions: KnowledgeBaseTranscribeService,
        @Optional() private readonly activityLog?: ActivityLogService,
    ) {}

    async transcribe(workId: string, uploadId: string): Promise<KbRecordingOutcome> {
        const upload = await this.uploads.findById(workId, uploadId);
        if (!upload) return { status: 'skipped', reason: 'upload-gone' };

        const source = recordingSourceOf(upload);
        if (source.bytes > RECORDING_MAX_BYTES) return this.giveUp(workId, upload, 'too-large');

        try {
            const result = await this.transcriptions.transcribeUpload({
                workId,
                uploadId,
                sourceStoragePath: source.storagePath,
                sourceMimeType: source.mimeType,
            });
            await this.markTranscribed(workId, upload);
            return { status: 'completed', ...result };
        } catch (error) {
            if (error instanceof DemoFeatureDisabledError) {
                return { status: 'skipped', reason: 'transcription-disabled' };
            }
            const problem = lastingProblemOf(error);
            if (!problem) throw error;
            return this.giveUp(workId, upload, problem);
        }
    }

    /** Settles a recording no further try is made for. A row that is settled already stays as it is. */
    async fail(workId: string, uploadId: string, problem: KbRecordingProblem): Promise<void> {
        const upload = await this.uploads.findById(workId, uploadId);
        if (!upload) return;
        const isWaiting = upload.extractionStatus === KbUploadExtractionStatus.RUNNING;
        if (!isWaiting) return;
        await this.giveUp(workId, upload, problem);
    }

    private async markTranscribed(workId: string, upload: WorkKnowledgeUpload): Promise<void> {
        await this.uploads.updateById(workId, upload.id, {
            extractionStatus: KbUploadExtractionStatus.SUCCEEDED,
            extractionFinishedAt: new Date(),
            extractionError: null,
            metadata: withoutRecordingProblem(upload.metadata),
        });
    }

    private async giveUp(
        workId: string,
        upload: WorkKnowledgeUpload,
        problem: KbRecordingProblem,
    ): Promise<KbRecordingOutcome> {
        await this.uploads.updateById(workId, upload.id, {
            extractionStatus: KbUploadExtractionStatus.FAILED,
            extractionFinishedAt: new Date(),
            extractionError: RECORDING_PROBLEM_TEXT[problem],
            metadata: { ...(upload.metadata ?? {}), recordingProblem: problem },
        });
        await this.recordFailure(workId, upload, problem);
        return { status: 'failed', reason: problem };
    }

    private async recordFailure(
        workId: string,
        upload: WorkKnowledgeUpload,
        problem: KbRecordingProblem,
    ): Promise<void> {
        if (!this.activityLog) return;
        const { KB_UPLOAD_TRANSCRIPTION_FAILED } = ActivityActionType;
        try {
            await this.activityLog.log({
                userId: upload.uploadedById,
                workId,
                actionType: KB_UPLOAD_TRANSCRIPTION_FAILED,
                action: KB_UPLOAD_TRANSCRIPTION_FAILED,
                status: ActivityStatus.FAILED,
                summary: `No text from ${upload.originalFilename}: ${RECORDING_PROBLEM_TEXT[problem]}`,
                details: { uploadId: upload.id, problem },
            });
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(`No activity line for the failed recording ${upload.id}: ${reason}`);
        }
    }
}

function lastingProblemOf(error: unknown): KbRecordingProblem | null {
    if (error instanceof TranscriptionNotConfiguredError) return 'no-provider';
    if (error instanceof NoProviderError) return 'no-provider';
    if (error instanceof ProviderNotFoundError) return 'no-provider';
    if (error instanceof NoSpeechHeardError) return 'no-speech';
    const message = error instanceof Error ? error.message : '';
    if (MISSING_KEY.test(message)) return 'no-provider';
    return null;
}
