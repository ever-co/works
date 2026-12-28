import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';

const h = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: h.spawn }));
vi.mock('@ever-works/agent/config', () => ({
    config: { kb: { getFfmpegBin: () => 'ffmpeg', getAudioOutputCodec: () => 'libmp3lame' } },
}));

import { RecordingProblemError, extractSound } from '../recording-sound';

/** ffmpeg as it ends: with an exit code, stopped from outside (null), or not there at all. */
function ffmpegEndsWith(end: number | null | NodeJS.ErrnoException, said = ''): void {
    h.spawn.mockImplementation(() => {
        const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
        setImmediate(() => {
            child.stderr.emit('data', Buffer.from(said));
            if (end instanceof Error) child.emit('error', end);
            else child.emit('close', end);
        });
        return child;
    });
}

describe('extractSound', () => {
    beforeEach(() => {
        h.spawn.mockReset();
    });

    it('writes small mono sound without the picture', async () => {
        ffmpegEndsWith(0);

        await extractSound('/tmp/original', '/tmp/sound.mp3');

        const [bin, args] = h.spawn.mock.calls[0] as [string, string[]];
        expect(bin).toBe('ffmpeg');
        expect(args.join(' ')).toContain('-i /tmp/original -vn -map 0:a:0');
        expect(args.join(' ')).toContain('-ac 1 -ar 16000 -b:a 32k /tmp/sound.mp3');
    });

    it('names a file without sound, and keeps what ffmpeg said about it', async () => {
        ffmpegEndsWith(1, "Stream map '0:a:0' matches no streams.");

        await expect(extractSound('in', 'out')).rejects.toMatchObject({
            problem: 'no-sound',
            message: expect.stringContaining('matches no streams'),
        });
    });

    it('does not blame the recording when the disk of the worker is full', async () => {
        ffmpegEndsWith(1, 'Error writing trailer: No space left on device');

        const error = await extractSound('in', 'out').catch((e: unknown) => e);
        expect(error).not.toBeInstanceOf(RecordingProblemError);
        expect(String(error)).toContain('No space left on device');
    });

    it('names a worker without ffmpeg', async () => {
        ffmpegEndsWith(Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' }));

        await expect(extractSound('in', 'out')).rejects.toMatchObject({ problem: 'no-converter' });
    });

    it('lets the job try again when ffmpeg was stopped from outside', async () => {
        ffmpegEndsWith(null);

        const error = await extractSound('in', 'out').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(RecordingProblemError);
    });
});
