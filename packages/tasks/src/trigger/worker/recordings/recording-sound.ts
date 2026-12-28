import { spawn } from 'node:child_process';
import type { KbRecordingProblem } from '@ever-works/contracts';
import { config } from '@ever-works/agent/config';

/** What no further try changes: the upload's row names it. */
export class RecordingProblemError extends Error {
    constructor(
        readonly problem: KbRecordingProblem,
        detail = '',
    ) {
        super(`No text from this recording: ${problem}. ${detail}`.trim());
        this.name = 'RecordingProblemError';
    }
}

/**
 * Speech needs one channel at 16 kHz. At 32 kbit/s about 100 minutes fit into
 * the 25 MB one transcription takes.
 */
const SPEECH_QUALITY = ['-ac', '1', '-ar', '16000', '-b:a', '32k'];

/** Kept from what ffmpeg says, for the log. */
const LOG_TAIL_CHARS = 400;

/** What ffmpeg says about the worker and not about the recording. */
const WORKER_PROBLEM = /no space left on device|cannot allocate memory|unknown encoder/i;

/** Writes the sound of the recording at `input` to `output`, without its picture. */
export async function extractSound(input: string, output: string): Promise<void> {
    const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y'];
    args.push('-i', input, '-vn', '-map', '0:a:0');
    args.push('-c:a', config.kb.getAudioOutputCodec(), ...SPEECH_QUALITY, output);

    const { exitCode, said } = await runFfmpeg(args);
    if (exitCode === 0) return;
    // Stopped from outside, or short of disk or memory: another try may end differently.
    const isWorkerProblem = exitCode === null || WORKER_PROBLEM.test(said);
    if (isWorkerProblem) throw new Error(`ffmpeg was stopped: ${said}`);
    throw new RecordingProblemError('no-sound', said);
}

function runFfmpeg(args: string[]): Promise<{ exitCode: number | null; said: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn(config.kb.getFfmpegBin(), args, {
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        let said = '';
        child.stderr.on('data', (chunk: Buffer) => {
            said = `${said}${chunk.toString('utf8')}`.slice(-LOG_TAIL_CHARS);
        });
        child.on('error', (error: NodeJS.ErrnoException) => {
            const isMissing = error.code === 'ENOENT';
            reject(isMissing ? new RecordingProblemError('no-converter') : error);
        });
        child.on('close', (exitCode) => resolve({ exitCode, said }));
    });
}
