import { task } from '@trigger.dev/sdk';
import type { KbNormalizeMediaPayload } from '@ever-works/agent/tasks';
import {
    convertRecording,
    settleFailedRecording,
} from '../../trigger/worker/recordings/convert-recording';

/**
 * EW-643 Phase 3 slice 2 — ffmpeg-backed audio normalization.
 *
 * For an audio/* upload no speech-to-text provider reads as it is (AMR, AIFF),
 * or one above 25 MB: ffmpeg makes a small mono MP3 of it, the API keeps that
 * under `kb-originals/normalized/` and starts `kb-transcribe`.
 *
 * See the `kb-normalize-video` task header for the env knobs + retry +
 * concurrency rationale (shared).
 */
export const kbNormalizeAudioTask = task<'kb-normalize-audio', KbNormalizeMediaPayload>({
    id: 'kb-normalize-audio',
    maxDuration: 900, // 15 min, enough for a multi-hour podcast
    run: async (payload) => {
        if (payload.mediaKind !== 'audio') {
            throw new Error(
                `kb-normalize-audio received non-audio payload (mediaKind=${payload.mediaKind})`,
            );
        }
        return convertRecording('KbNormalizeAudio', payload);
    },
    onFailure: ({ payload }) => settleFailedRecording('KbNormalizeAudio', payload),
});
