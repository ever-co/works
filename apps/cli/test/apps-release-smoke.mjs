/** Requires the built CLI and ever-one on PATH. Only talks to loopback. */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const repository = 'https://github.com/acme/paper';
const tag = 'v1.0.0';
const commit = '0123456789abcdef0123456789abcdef01234567';

function readLoopback(address) {
    const url = new URL(address);
    assert.equal(url.protocol, 'http:');
    assert.match(url.hostname, /^app-[a-f0-9]+\.localhost$/);
    assert.ok(url.port);
    return new Promise((resolve, reject) => {
        const request = get(
            { hostname: '127.0.0.1', port: url.port, path: '/', headers: { Host: url.host } },
            (response) => {
                if (response.statusCode !== 200) {
                    response.resume();
                    reject(new Error('Unexpected HTTP status ' + response.statusCode));
                    return;
                }
                const chunks = [];
                response.on('data', (chunk) => chunks.push(chunk));
                response.on('error', reject);
                response.on('end', () => resolve(Buffer.concat(chunks)));
            },
        );
        request.setTimeout(10000, () => request.destroy(new Error('Timeout reading local App')));
        request.on('error', reject);
    });
}

test(
    'install an independent signed release, reject a changed digest and serve the approved bytes',
    {
        timeout: 300000,
        skip: process.platform === 'win32' && 'Run in WSL for POSIX interrupt forwarding.',
    },
    async () => {
        const cwd = await mkdtemp(join(tmpdir(), 'works-app-release-'));
        const env = {
            PATH: process.env.PATH,
            HOME: cwd,
            USERPROFILE: cwd,
            EVER_WORKS_SCOPE_SLUG: 'invalid scope',
            SystemRoot: process.env.SystemRoot,
            TEMP: cwd,
            TMP: cwd,
        };
        const run = (command, args) =>
            promisify(execFile)(command, args, { cwd, env, timeout: 60000 });
        const one = (...args) => run('ever-one', ['app', ...args]);
        await one('new', 'paper', '--no-git');
        await one('keygen', '--out', 'publisher.der');
        await one(
            'pack',
            '--dir',
            'paper',
            '--repository',
            repository,
            '--tag',
            tag,
            '--key',
            'publisher.der',
            '--commit',
            commit,
        );
        const release = [
            cli,
            'apps',
            'install',
            repository + '/releases/tag/' + tag,
            '--via',
            'one',
            '--release-file',
            'ever-app-release.json',
            '--json',
        ];
        // A downloaded project cannot choose the publisher just by setting a variable.
        await writeFile(
            join(cwd, '.env'),
            'ONE_APP_PUBLISHER_KEY=' + join(cwd, 'publisher.pem') + '\n',
        );
        const noKey = [...release, '--dry-run'];
        await assert.rejects(
            run(process.execPath, noKey),
            (error) => error.code === 3 && JSON.parse(error.stdout).status === 'approval_required',
        );
        const install = [...release, '--publisher-key', 'publisher.pem'];
        const preview = JSON.parse((await run(process.execPath, [...install, '--dry-run'])).stdout);
        assert.equal(preview.status, 'verified');
        assert.equal(preview.commit, commit);
        assert.equal(preview.tag, tag);
        assert.match(preview.package, /^sha256:[a-f0-9]{64}$/);

        const other = 'sha256:' + (preview.package.endsWith('0') ? '1' : '0').repeat(64);
        await assert.rejects(
            run(process.execPath, [...install, '--digest', other, '--dry-run']),
            (error) => Number.isInteger(error.code) && error.code !== 0,
        );

        const saved = JSON.parse(
            (await run(process.execPath, [...install, '--remember-publisher', '--no-run'])).stdout,
        );
        assert.equal(saved.status, 'installed');
        assert.equal(saved.package, preview.package);
        assert.ok(!saved.url);
        await assert.rejects(
            run(process.execPath, [...install, '--no-run', '--dry-run']),
            (error) => error.code === 2 && JSON.parse(error.stdout).error.code === 'invalid_input',
        );
        // The remembered repository key must work without the explicit key option.
        const child = spawn(
            process.execPath,
            [...release, '--digest', preview.package, '--local'],
            { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] },
        );
        const done = once(child, 'exit');
        const lines = createInterface({ input: child.stdout });
        try {
            const [line] = await Promise.race([
                once(lines, 'line', { signal: AbortSignal.timeout(60000) }),
                done.then(() => {
                    throw new Error('Installer exited before reporting a local address.');
                }),
            ]);
            const report = JSON.parse(line);
            assert.equal(report.status, 'serving');
            assert.equal(report.package, preview.package);
            const html = await readLoopback(report.url);
            assert.deepEqual(html, await readFile(join(cwd, 'paper', 'public', 'index.html')));
        } finally {
            lines.close();
            if (child.exitCode === null) child.kill('SIGINT');
            const [exitCode] = await done;
            assert.equal(exitCode, 0, 'Installer should exit cleanly after SIGINT');
        }
        const trusted = JSON.parse((await run(process.execPath, noKey)).stdout);
        assert.equal(trusted.status, 'verified');
        assert.equal(trusted.package, preview.package);
    },
);
