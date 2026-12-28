import { randomUUID } from 'node:crypto';
import { logger, task } from '@trigger.dev/sdk';
import type { KbTranscribePayload } from '@ever-works/agent/tasks';
import {
    hasDrainedCredentials,
    jobsOf,
    settleFailedRecording,
} from '../../trigger/worker/recordings/convert-recording';
import { watchBackgroundCall } from '../../trigger/worker/utils/watch-background-call.utils';
import { withWorkerContext } from '../../trigger/worker/utils/worker-context.utils';

/** The job runtime's hard ceiling for this task, in seconds: long enough for a slow provider. */
const MAX_DURATION_SECONDS = 1800;

/** How long before that ceiling the task stops watching: one last ask takes up to 45 s. */
const WATCH_MARGIN_MS = 60_000;

/**
 * EW-643 Phase 3 slice 2 — speech-to-text task.
 *
 * Asks the API to turn the recording of an upload into a document
 * (`KnowledgeBaseRecordingService`). The worker owns no database and no
 * storage, so the sound, the provider call and the document stay in the API,
 * and only the ids cross the internal channel.
 *
 * Idempotent: a recording that has its transcript is not transcribed again.
 *
 * `failed` and `skipped` outcomes are acked, not retried: the upload's row
 * already says why (no provider, too large, no speech), or the instance is a
 * demo, or the upload is gone. Everything else is retried, and the row is
 * marked failed after the last try.
 */
export const kbTranscribeTask = task<'kb-transcribe', KbTranscribePayload>({
    id: 'kb-transcribe',
    maxDuration: MAX_DURATION_SECONDS,
    run: async (payload) => {
        const watchUntil = Date.now() + MAX_DURATION_SECONDS * 1000 - WATCH_MARGIN_MS;
        const { workId, uploadId } = payload;

        return withWorkerContext('KbTranscribe', async (appContext) => {
            const isDrained = await hasDrainedCredentials(appContext, payload);
            if (isDrained) {
                return { status: 'skipped', reason: 'credentials-drained', workId, uploadId };
            }

            const callId = randomUUID();
            const outcome = await watchBackgroundCall(
                () => jobsOf(appContext).transcribeRecording(workId, uploadId, callId),
                watchUntil,
            );
            logger.info('kb-transcribe: settled', { workId, uploadId, ...outcome });
            return { ...outcome, workId, uploadId };
        });
    },
    onFailure: ({ payload }) => settleFailedRecording('KbTranscribe', payload),
});
