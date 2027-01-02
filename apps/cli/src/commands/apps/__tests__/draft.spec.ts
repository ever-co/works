import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawn }));

const digest = 'sha256:' + 'c'.repeat(64);
const repository = 'https://github.com/example/paper';
const exit = process.exitCode;

afterEach(() => {
    spawn.mockReset();
    process.exitCode = exit;
    vi.unstubAllEnvs();
    vi.resetModules();
});

async function reader() {
    vi.stubEnv('ONE_URL', 'https://one.example');
    vi.stubEnv('ONE_API_KEY', 'one-only');
    vi.stubEnv('ONE_APP_PUBLISHER_KEY', 'publisher-only');
    vi.stubEnv('EVER_WORKS_TOKEN', 'works-only');
    const api = await import('../draft');
    vi.stubEnv('ONE_URL', 'https://project.example');
    return api;
}

function finish(code = 0) {
    spawn.mockImplementationOnce(() => {
        const child = new EventEmitter();
        queueMicrotask(() => child.emit('close', code));
        return child;
    });
}

describe('reviewing existing Apps', () => {
    it('sends only caller-selected One credentials for a remote read', async () => {
        const { draftApp } = await reader();
        finish();
        await draftApp('paper', {
            repository,
            ref: 'branch/paper',
            targetReport: ['local.json', 'node report.json'],
            json: true,
        });
        expect(spawn).toHaveBeenCalledWith(
            'ever-one',
            [
                'app',
                'draft',
                '--name',
                'paper',
                '--repository',
                repository,
                '--ref',
                'branch/paper',
                '--target-report',
                resolve('local.json'),
                '--target-report',
                resolve('node report.json'),
                '--json',
            ],
            expect.objectContaining({ shell: false, stdio: 'inherit' }),
        );
        const { env } = spawn.mock.calls[0][2];
        expect(env).toMatchObject({ ONE_URL: 'https://one.example', ONE_API_KEY: 'one-only' });
        expect(env).not.toHaveProperty('ONE_APP_PUBLISHER_KEY');
        expect(env).not.toHaveProperty('EVER_WORKS_TOKEN');
    });

    it.each([
        { flag: '--keep-in', destination: { keepIn: 'res_paper' } },
        { flag: '--pull-request', destination: { pullRequest: 'res_paper' } },
    ])('requires explicit acceptance for $flag', async ({ flag, destination }) => {
        const { draftApp } = await reader();
        const options = { repository, ref: 'main', ...destination, json: true };
        const args = [
            'app',
            'draft',
            '--repository',
            repository,
            '--ref',
            'main',
            flag,
            'res_paper',
        ];
        finish();
        await draftApp(undefined, options);
        expect(spawn.mock.calls[0][1]).toEqual([...args, '--json']);

        finish(2);
        await draftApp(undefined, { ...options, acceptDraft: digest });
        expect(spawn).toHaveBeenCalledTimes(2);
        expect(spawn.mock.calls[1][1]).toEqual([...args, '--accept-draft', digest, '--json']);
        expect(process.exitCode).toBe(2);
        for (const [, , { env }] of spawn.mock.calls) {
            expect(env).toMatchObject({ ONE_URL: 'https://one.example', ONE_API_KEY: 'one-only' });
            expect(env).not.toHaveProperty('ONE_APP_PUBLISHER_KEY');
            expect(env).not.toHaveProperty('EVER_WORKS_TOKEN');
        }
    });

    it('blocks ambiguous or malformed repository writes before starting One', async () => {
        const { draftApp } = await reader();
        const keepIn = 'res_paper';
        for (const options of [
            { keepIn },
            { pullRequest: keepIn },
            { repository, keepIn, pullRequest: keepIn },
            { repository, acceptDraft: digest },
            { repository, keepIn: '--json' },
            { repository, pullRequest: '' },
            { repository, keepIn, acceptDraft: 'sha256:abcd' },
        ])
            await expect(draftApp(undefined, options)).rejects.toMatchObject({ exitCode: 2 });
        expect(spawn).not.toHaveBeenCalled();
    });

    it.each(['ONE_URL', 'ONE_API_KEY'])('refuses a blank %s even with a digest', async (key) => {
        vi.stubEnv('ONE_URL', 'https://one.example');
        vi.stubEnv('ONE_API_KEY', 'one-only');
        vi.stubEnv(key, ' ');
        const { draftApp } = await import('../draft');
        vi.stubEnv(key, 'project-value');
        await expect(
            draftApp('paper', { repository, keepIn: 'res_paper', acceptDraft: digest }),
        ).rejects.toMatchObject({ code: 'one_workspace_required', exitCode: 2 });
        expect(spawn).not.toHaveBeenCalled();
    });

    it('keeps acceptance and local inspection offline and binds each to the checkout', async () => {
        const { draftApp, adoptDraft } = await reader();
        finish();
        await draftApp(undefined, {});
        finish();
        const result = await adoptDraft(undefined, { fromDraft: digest });
        expect(result.data).toEqual({ file: '.works/works.yml', digest });
        expect(spawn.mock.calls[0][1]).toEqual(['app', 'draft', '--dir', process.cwd()]);
        expect(spawn.mock.calls[1][1]).toEqual([
            'app',
            'init',
            '--dir',
            process.cwd(),
            '--from-draft',
            digest,
        ]);
        for (const [, , { env }] of spawn.mock.calls) {
            for (const key of ['ONE_URL', 'ONE_API_KEY', 'EVER_WORKS_TOKEN', 'ONE_APP_PUBLISHER_KEY'])
                expect(env).not.toHaveProperty(key);
        }
    });

    it('stops on an invalid selection or a refused digest without writing a fallback', async () => {
        const { draftApp, adoptDraft } = await reader();
        for (const opts of [{ ref: 'main' }, { repository, ref: '--json' }, { targetReport: ['x'] }])
            await expect(draftApp('paper', opts)).rejects.toMatchObject({ exitCode: 2 });
        for (const opts of [
            { fromDraft: 'not-a-digest' },
            { fromDraft: digest, public: true },
            { fromDraft: digest, starter: 'small' },
            { fromDraft: digest, port: '80' },
        ])
            await expect(adoptDraft('paper', opts)).rejects.toMatchObject({ exitCode: 2 });
        expect(spawn).not.toHaveBeenCalled();
        finish(2);
        await expect(adoptDraft('paper', { fromDraft: digest })).rejects.toMatchObject({
            code: 'draft_not_written',
        });
        expect(spawn).toHaveBeenCalledTimes(1);
    });
});
