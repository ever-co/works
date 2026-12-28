import { task } from '@trigger.dev/sdk';
import type { KbNormalizeMediaPayload } from '@ever-works/agent/tasks';
import {
    convertRecording,
    settleFailedRecording,
} from '../../trigger/worker/recordings/convert-recording';

/**
 * EW-643 Phase 3 slice 2 — ffmpeg-backed video normalization.
 *
 * For a video/* upload no speech-to-text provider reads as it is (MOV, AVI,
 * MKV), or one above 25 MB. The task asks the API for the video, makes a small
 * mono MP3 of its sound with ffmpeg, and hands that back. The API keeps it
 * under `kb-originals/normalized/` and starts `kb-transcribe`.
 *
 * Env knobs:
 *   - KB_FFMPEG_BIN         — path to the ffmpeg binary. Default: `FFMPEG_PATH`,
 *                              which the `ffmpeg()` extension of
 *                              `trigger.config.ts` sets, then `ffmpeg`.
 *   - KB_MEDIA_NORMALIZE    — read by the API: when `false` it never starts this
 *                              task and sends the file as it is.
 *   - KB_AUDIO_OUTPUT_CODEC / KB_AUDIO_OUTPUT_EXT — `libmp3lame` / `mp3`.
 *
 * What another try cannot change (no ffmpeg, no sound in the file) is acked,
 * and the upload's row names it. Everything else is retried, and the row is
 * marked failed after the last try.
 */
export const kbNormalizeVideoTask = task<'kb-normalize-video', KbNormalizeMediaPayload>({
    id: 'kb-normalize-video',
    maxDuration: 1800, // 30 min, enough for a 4K hour-long talk
    run: async (payload) => {
        if (payload.mediaKind !== 'video') {
            throw new Error(
                `kb-normalize-video received non-video payload (mediaKind=${payload.mediaKind})`,
            );
        }
        return convertRecording('KbNormalizeVideo', payload);
    },
    onFailure: ({ payload }) => settleFailedRecording('KbNormalizeVideo', payload),
});
