import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installRelease } from '../install';

const launch = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawn: launch }));
const url = 'https://github.com/example/notes';
const opts = { via: 'one', publisherKey: 'key with spaces.pub' };
const resource = 'res_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const project = 'paper-2';
const serverGroup = 'west_2.dev-A';
const target = 'tgt_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const approvePlan = 'sha256:' + 'b'.repeat(64);
const publisherSha256 = 'a'.repeat(64);
const publisherWorkspace = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const exit = process.exitCode;
afterEach(() => {
    launch.mockReset();
    process.exitCode = exit;
    vi.unstubAllEnvs();
});

describe('independent publisher release', () => {
    it('serves a folder through One without publisher, Works or platform credentials', async () => {
        const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
        launch.mockReturnValue(child);
        for (const key of [
            'ONE_URL',
            'ONE_API_KEY',
            'ONE_APP_PUBLISHER_KEY',
            'EVER_WORKS_TOKEN',
            'NODE_OPTIONS',
            'ONE_APP_WORKERD',
        ])
            vi.stubEnv(key, 'test-only');
        vi.resetModules();
        const { previewWithOne } = await import('../one');
        vi.stubEnv('PATH', 'project-value');
        const running = previewWithOne('a folder', 4321, true);
        expect(launch).toHaveBeenCalledWith(
            'ever-one',
            ['dev', '--dir', resolve('a folder'), '--port', '4321', '--json'],
            expect.objectContaining({ shell: false, stdio: 'inherit' }),
        );
        const childEnv = launch.mock.calls[0][2].env;
        expect(Object.values(childEnv)).not.toContain('test-only');
        expect(childEnv.PATH).not.toEqual('project-value');
        child.emit('close', 0);
        await running;
    });

    it('passes arguments verbatim and keeps credentials and shell startup hooks out', async () => {
        const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
        launch.mockReturnValue(child);
        vi.stubEnv('EVER_WORKS_TOKEN', 'test-only');
        vi.stubEnv('WORKS_TOKEN', 'test-only');
        vi.stubEnv('NODE_OPTIONS', 'test-only');
        vi.stubEnv('ONE_URL', 'https://one.example');
        vi.stubEnv('ONE_API_KEY', 'one-only');
        vi.resetModules();
        const installer = await import('../install');
        vi.stubEnv('ONE_URL', 'https://project.example');
        const running = installer.installRelease(url, {
            ...opts,
            dryRun: true,
            json: true,
            target: 'tgt_production',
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
                'tgt_production',
                '--dry-run',
                '--json',
            ],
            expect.objectContaining({ shell: false, stdio: 'inherit' }),
        );
        expect(launch.mock.calls[0][2].env).not.toHaveProperty('EVER_WORKS_TOKEN');
        expect(launch.mock.calls[0][2].env).not.toHaveProperty('WORKS_TOKEN');
        expect(launch.mock.calls[0][2].env).not.toHaveProperty('NODE_OPTIONS');
        expect(launch.mock.calls[0][2].env).toMatchObject({
            ONE_API_KEY: 'one-only',
            ONE_URL: 'https://one.example',
        });
        child.emit('close', 6);
        await running;
        expect(process.exitCode).toBe(3);
    });

    it('keeps target credentials out of local installs and does not trust a project key', async () => {
        vi.stubEnv('ONE_URL', 'https://one.example');
        vi.stubEnv('ONE_API_KEY', 'one-only');
        vi.stubEnv('ONE_APP_PUBLISHER_KEY', undefined);
        vi.resetModules();
        const installer = await import('../install');
        vi.stubEnv('ONE_APP_PUBLISHER_KEY', '/project/key.pem');
        const child = new EventEmitter();
        launch.mockReturnValue(child);
        const running = installer.installRelease(url, { via: 'one', local: true });
        expect(launch.mock.calls[0][1]).toEqual(['install', url, '--local']);
        const env = launch.mock.calls[0][2].env;
        expect(env).not.toHaveProperty('ONE_URL');
        expect(env).not.toHaveProperty('ONE_API_KEY');
        expect(env).not.toHaveProperty('ONE_APP_PUBLISHER_KEY');
        child.emit('close', 0);
        await running;
    });

    it('saves a verified release without starting it or passing One credentials', async () => {
        vi.stubEnv('ONE_API_KEY', 'one-only');
        vi.stubEnv('ONE_URL', 'https://one.example');
        vi.resetModules();
        const installer = await import('../install');
        const child = new EventEmitter();
        launch.mockReturnValue(child);
        const running = installer.installRelease(url, {
            ...opts,
            run: false,
            rememberPublisher: true,
        });
        const [, args, { env }] = launch.mock.calls[0];
        expect(args).toEqual([
            'install',
            url,
            '--publisher-key',
            resolve(opts.publisherKey),
            '--remember-publisher',
            '--no-run',
        ]);
        expect(env).not.toHaveProperty('ONE_API_KEY');
        expect(env).not.toHaveProperty('ONE_URL');
        child.emit('close', 0);
        await running;
    });

    it('forwards opt-in publisher trust and optional online asset verification', async () => {
        const child = new EventEmitter();
        launch.mockReturnValue(child);
        const running = installRelease(url, {
            ...opts,
            local: true,
            rememberPublisher: true,
            requireAssetDigest: true,
        });
        expect(launch.mock.calls[0][1]).toEqual([
            'install',
            url,
            '--publisher-key',
            resolve(opts.publisherKey),
            '--remember-publisher',
            '--require-asset-digest',
            '--local',
        ]);
        child.emit('close', 0);
        await running;
    });

    it('uses the shell One connection only for the explicit workspace decision', async () => {
        vi.stubEnv('ONE_URL', 'https://server.example');
        vi.stubEnv('ONE_API_KEY', 'one-only');
        vi.stubEnv('ONE_APP_PUBLISHER_KEY', 'publisher-path');
        vi.stubEnv('EVER_WORKS_TOKEN', 'test-only');
        vi.resetModules();
        const installer = await import('../install');
        vi.stubEnv('ONE_URL', 'https://project.example');
        vi.stubEnv('ONE_API_KEY', 'project-value');
        const child = new EventEmitter();
        launch.mockReturnValue(child);
        const running = installer.installRelease(url, {
            via: 'one',
            publisherWorkspace,
            run: false,
            json: true,
        });
        expect(launch.mock.calls[0][1]).toEqual([
            'install',
            url,
            '--publisher-workspace',
            publisherWorkspace,
            '--no-run',
            '--json',
        ]);
        const env = launch.mock.calls[0][2].env;
        expect(env.ONE_URL).toEqual('https://server.example');
        expect(env.ONE_API_KEY).toEqual('one-only');
        expect(env).not.toHaveProperty('ONE_APP_PUBLISHER_KEY');
        expect(env).not.toHaveProperty('EVER_WORKS_TOKEN');
        child.emit('close', 0);
        await running;
    });

    it('sends a trusted fingerprint locally without forwarding platform credentials', async () => {
        vi.stubEnv('ONE_API_KEY', 'one-only');
        vi.stubEnv('ONE_URL', 'https://one.example');
        vi.resetModules();
        const installer = await import('../install');
        const child = new EventEmitter();
        launch.mockReturnValue(child);
        const running = installer.installRelease(url, {
            via: 'one',
            publisherSha256,
            rememberPublisher: true,
            local: true,
        });
        expect(launch.mock.calls[0][1]).toEqual([
            'install',
            url,
            '--publisher-sha256',
            publisherSha256,
            '--remember-publisher',
            '--local',
        ]);
        expect(launch.mock.calls[0][2].env).not.toHaveProperty('ONE_API_KEY');
        expect(launch.mock.calls[0][2].env).not.toHaveProperty('ONE_URL');
        child.emit('close', 0);
        await running;
    });

    it.each([
        { name: 'resource', destination: { resource }, flags: ['--resource', resource] },
        {
            name: 'project',
            destination: { project, target },
            flags: ['--target', target, '--project', project],
        },
        {
            name: 'server group',
            destination: { project, serverGroup },
            flags: ['--project', project, '--server-group', serverGroup],
        },
        {
            name: 'specific group member',
            destination: { project, target, serverGroup },
            flags: ['--target', target, '--project', project, '--server-group', serverGroup],
        },
    ])(
        'plans and confirms a One $name deployment with the exact returned hash',
        async ({ destination, flags }) => {
            vi.stubEnv('ONE_API_KEY', 'one-only');
            vi.stubEnv('ONE_URL', 'https://one.example');
            vi.stubEnv('EVER_WORKS_TOKEN', 'never-forward');
            vi.resetModules();
            const installer = await import('../install');
            // Project .env is loaded only after importing the installer.
            vi.stubEnv('ONE_URL', 'https://project.example');
            vi.stubEnv('ONE_API_KEY', 'from-project');
            const options = {
                via: 'one',
                publisherSha256: 'sha256:' + publisherSha256,
                ...destination,
                json: true,
            };
            const args = ['install', url, '--publisher-sha256', options.publisherSha256, ...flags];
            const checking = new EventEmitter();
            launch.mockReturnValue(checking);
            const dry = installer.installRelease(url, { ...options, dryRun: true });
            expect(launch.mock.calls[0][1]).toEqual([...args, '--dry-run', '--json']);
            expect(launch.mock.calls[0][2].env).toMatchObject({
                ONE_API_KEY: 'one-only',
                ONE_URL: 'https://one.example',
            });
            expect(launch.mock.calls[0][2].env).not.toHaveProperty('EVER_WORKS_TOKEN');
            checking.emit('close', 0);
            await dry;
            const confirming = new EventEmitter();
            launch.mockReturnValue(confirming);
            const applied = installer.installRelease(url, { ...options, approvePlan });
            expect(launch.mock.calls[1][1]).toEqual([
                ...args,
                '--approve-plan',
                approvePlan,
                '--json',
            ]);
            confirming.emit('close', 1);
            await applied;
            expect(process.exitCode).toBe(1);
        },
    );

    it('rejects invalid publisher, target and metadata combinations', async () => {
        for (const options of [
            { via: 'one', rememberPublisher: true },
            { ...opts, rememberPublisher: true, dryRun: true },
            { ...opts, rememberPublisher: true, target: 'tgt_prod' },
            { ...opts, requireAssetDigest: true, releaseFile: 'local.json' },
            { ...opts, target: 'production' },
            { ...opts, target: '' },
            { ...opts, publisherKey: '' },
            { ...opts, releaseFile: '' },
            { ...opts, resource: '' },
            { ...opts, resource: 'res_short' },
            { ...opts, resource: 'res_8' + 'A'.repeat(25) },
            { ...opts, resource, target: 'tgt_prod' },
            { ...opts, run: false, target },
            { ...opts, run: false, resource },
            { ...opts, run: false, dryRun: true },
            { ...opts, run: false, project, serverGroup },
            { ...opts, serverGroup },
            { ...opts, target, serverGroup },
            { ...opts, project, serverGroup, resource },
            { ...opts, project, serverGroup, local: true },
            { ...opts, project, serverGroup, rememberPublisher: true },
            { ...opts, project, serverGroup: '' },
            { ...opts, project, serverGroup: '--flag' },
            { ...opts, project, serverGroup: 'west.' },
            { ...opts, project, serverGroup: 'west east' },
            { ...opts, project, serverGroup: 'x'.repeat(64) },
            { ...opts, project },
            { ...opts, project, resource },
            { ...opts, project, target, resource },
            { ...opts, project, target, local: true },
            { ...opts, project, target, rememberPublisher: true },
            { ...opts, project, target, approvePlan, dryRun: true },
            { ...opts, project, target, approvePlan: 'wrong' },
            { ...opts, target, approvePlan },
            { ...opts, project: '', target },
            { ...opts, project: '--other', target },
            { ...opts, project: 'A/B', target },
            { ...opts, project: 'x'.repeat(101), target },
            { ...opts, resource, local: true },
            { ...opts, resource, rememberPublisher: true },
            { ...opts, resource, approvePlan, dryRun: true },
            { ...opts, resource, approvePlan: 'wrong' },
            { ...opts, approvePlan },
            { ...opts, publisherSha256 },
            { via: 'one', publisherWorkspace: 'invalid' },
            { via: 'one', publisherWorkspace, publisherSha256 },
            { ...opts, publisherWorkspace },
            { via: 'one', publisherWorkspace, rememberPublisher: true },
            { via: 'one', publisherWorkspace, releaseFile: 'offline.json' },
            { via: 'one', publisherWorkspace, target },
            { via: 'one', publisherWorkspace, resource },
            { via: 'one', publisherWorkspace, project, serverGroup },
            { via: 'one', publisherSha256, releaseFile: 'offline.json' },
            { via: 'one', publisherSha256: publisherSha256.slice(0, 16) },
            { via: 'one', publisherSha256: 'x'.repeat(64) },
        ]) {
            await expect(installRelease(url, options)).rejects.toMatchObject({ exitCode: 2 });
        }
        await expect(installRelease(url + '/releases/tag/v1..2', opts)).rejects.toMatchObject({
            exitCode: 2,
        });
        expect(launch).not.toHaveBeenCalled();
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
