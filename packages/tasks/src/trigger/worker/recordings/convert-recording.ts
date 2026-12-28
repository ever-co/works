import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { logger } from '@trigger.dev/sdk';
import type { KbRecordingProblem } from '@ever-works/contracts';
import { config } from '@ever-works/agent/config';
import { RECORDING_MAX_BYTES } from '@ever-works/agent/services';
import type { KbNormalizeMediaPayload, KnowledgeBaseJobs } from '@ever-works/agent/tasks';
import { KNOWLEDGE_BASE_JOBS } from '../modules/trigger-internal.module';
import { TenantRuntimeBindingResolverService } from '../services/tenant-runtime-binding-resolver.service';
import {
    TriggerInternalApiClient,
    TriggerInternalApiError,
} from '../services/trigger-internal-api.client';
import { withWorkerContext } from '../utils/worker-context.utils';
import { RecordingProblemError, extractSound } from './recording-sound';

export interface RecordingIds {
    readonly workId: string;
    readonly uploadId: string;
}

export type ConversionOutcome = RecordingIds &
    (
        | { readonly status: 'completed'; readonly soundBytes: number }
        | { readonly status: 'failed'; readonly reason: KbRecordingProblem }
        | {
              readonly status: 'skipped';
              readonly reason: 'credentials-drained' | 'upload-gone';
          }
    );

/**
 * Takes the sound out of a recording no speech-to-text provider reads as it is,
 * and hands it to the API, which keeps it and starts the transcription. The
 * worker has ffmpeg and neither the storage nor the database.
 */
export async function convertRecording(
    contextName: string,
    payload: KbNormalizeMediaPayload,
): Promise<ConversionOutcome> {
    const { workId, uploadId } = payload;
    return withWorkerContext(contextName, async (appContext) => {
        const isDrained = await hasDrainedCredentials(appContext, payload);
        if (isDrained)
            return { status: 'skipped', reason: 'credentials-drained', workId, uploadId };

        const api = appContext.get(TriggerInternalApiClient);
        try {
            const soundBytes = await sendSoundOf(api, { workId, uploadId });
            return { status: 'completed', soundBytes, workId, uploadId };
        } catch (error) {
            if (isGone(error))
                return { status: 'skipped', reason: 'upload-gone', workId, uploadId };
            if (!(error instanceof RecordingProblemError)) throw error;
            const { problem } = error;
            logger.warn(error.message, { workId, uploadId });
            await jobsOf(appContext).failRecording(workId, uploadId, problem);
            return { status: 'failed', reason: problem, workId, uploadId };
        }
    });
}

/**
 * True when the tenant's credentials were replaced after the job was queued
 * (EW-742 P3.2 T22). The row then offers a Retry, which starts a job with the
 * new ones.
 */
export async function hasDrainedCredentials(
    appContext: INestApplicationContext,
    payload: RecordingIds & {
        readonly providerId?: string | null;
        readonly credentialVersion?: number | null;
    },
): Promise<boolean> {
    const { workId, uploadId } = payload;
    const binding = await appContext
        .get(TenantRuntimeBindingResolverService)
        .resolveForWork(payload, workId);
    if (binding.status !== 'drained') return false;

    logger.warn('A recording waits for a Retry: the credentials were replaced', {
        workId,
        uploadId,
        providerId: binding.providerId,
        credentialVersion: binding.credentialVersion,
        tenantId: binding.tenantId,
    });
    await jobsOf(appContext).failRecording(workId, uploadId, 'failed');
    return true;
}

/** After the last try: the row says that it failed, instead of waiting for ever. */
export async function settleFailedRecording(
    contextName: string,
    { workId, uploadId }: RecordingIds,
): Promise<void> {
    await withWorkerContext(contextName, async (appContext) => {
        await jobsOf(appContext).failRecording(workId, uploadId, 'failed');
    });
}

export function jobsOf(appContext: INestApplicationContext): KnowledgeBaseJobs {
    return appContext.get<KnowledgeBaseJobs>(KNOWLEDGE_BASE_JOBS);
}

async function sendSoundOf(
    api: TriggerInternalApiClient,
    { workId, uploadId }: RecordingIds,
): Promise<number> {
    const folder = await mkdtemp(join(tmpdir(), 'kb-recording-'));
    const ending = config.kb.getAudioOutputExt();
    const original = join(folder, 'original');
    const sound = join(folder, `sound.${ending}`);
    try {
        await api.downloadRecording(workId, uploadId, original);
        await extractSound(original, sound);
        const { size } = await stat(sound);
        if (size === 0) throw new RecordingProblemError('no-sound');
        if (size > RECORDING_MAX_BYTES) throw new RecordingProblemError('too-large');
        const mimeType = ending === 'mp3' ? 'audio/mpeg' : `audio/${ending}`;
        await api.sendRecordingSound(workId, uploadId, await readFile(sound), mimeType);
        return size;
    } finally {
        await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
}

function isGone(error: unknown): boolean {
    const isAnswer = error instanceof TriggerInternalApiError;
    // An API older than this worker has no such route either, and says so differently.
    return isAnswer && error.status === 404 && error.message.includes('no longer exists');
}
