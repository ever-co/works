import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installRelease } from '../install';

const launch = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawn: launch }));
const url = 'https://github.com/example/notes';
const opts = { via: 'one', publisherKey: 'key with spaces.pub' };
const exit = process.exitCode;
afterEach(() => {
    launch.mockReset();
    process.exitCode = exit;
    vi.unstubAllEnvs();
});

describe('independent publisher release', () => {
    it('passes arguments verbatim and keeps credentials and shell startup hooks out', async () => {
        const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
        launch.mockReturnValue(child);
        vi.stubEnv('EVER_WORKS_TOKEN', 'test-only');
        vi.stubEnv('NODE_OPTIONS', 'test-only');
        const running = installRelease(url, {
            ...opts,
            dryRun: true,
            json: true,
            target: 'production',
            releaseFile: 'downloaded file',
        });
        expect(launch).toHaveBeenCalledWith(
            'ever-one',
            [
                'install',
                url,
                '--publisher-key',
                resolve(opts.publisherKey),
                '--release-file',
                resolve('downloaded file'),
                '--target',
                'production',
                '--dry-run',
                '--json',
            ],
            expect.objectContaining({ shell: false, stdio: 'inherit' }),
        );
        expect(launch.mock.calls[0][2].env).not.toHaveProperty('EVER_WORKS_TOKEN');
        expect(launch.mock.calls[0][2].env).not.toHaveProperty('NODE_OPTIONS');
        child.emit('close', 6);
        await running;
        expect(process.exitCode).toBe(3);
    });

    it('pins the exact GitHub tag and reviewed package digest', async () => {
        const child = new EventEmitter();
        launch.mockReturnValue(child);
        const digest = 'sha256:' + '1'.repeat(64);
        const tag = url + '/releases/tag/v1.0.0';
        const running = installRelease(tag, { ...opts, digest });
        expect(launch.mock.calls[0][1]).toEqual([
            'install',
            tag,
            '--publisher-key',
            resolve(opts.publisherKey),
            '--digest',
            digest,
        ]);
        child.emit('close', 0);
        await running;
        await expect(
            installRelease(url, { ...opts, digest: 'not-a-digest' }),
        ).rejects.toMatchObject({ exitCode: 2 });
    });

    it('does not silently build or switch providers', async () => {
        const child = new EventEmitter();
        launch.mockReturnValue(child);
        const running = installRelease(url, { ...opts, local: true });
        expect(launch.mock.calls[0][1]).toContain('--local');
        child.emit('error', new Error('not installed'));
        await expect(running).rejects.toMatchObject({ code: 'one_unavailable' });
        expect(launch).toHaveBeenCalledTimes(1);
    });

    it('requires explicit delegation and rejects ambiguous inputs', async () => {
        await expect(installRelease(url, {})).rejects.toMatchObject({ exitCode: 2 });
        await expect(
            installRelease(url, { ...opts, local: true, target: 'both' }),
        ).rejects.toMatchObject({ exitCode: 2 });
        await expect(installRelease(url + ';x', opts)).rejects.toMatchObject({ exitCode: 2 });
        await expect(
            installRelease(url, { ...opts, target: '--not-a-target' }),
        ).rejects.toMatchObject({ exitCode: 2 });
        expect(launch).not.toHaveBeenCalled();
    });
});
