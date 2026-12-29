/** Run after pnpm --filter ever-works-cli build. No outside service or real user account. */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { test } from 'node:test';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const root = await mkdtemp(join(tmpdir(), 'works-app-smoke-'));
const env = {
    ...process.env,
    HOME: root,
    USERPROFILE: root,
    EVER_WORKS_SCOPE_SLUG: 'invalid scope',
};
const run = async (cwd, ...args) => {
    const { stdout } = await promisify(execFile)(
        process.execPath,
        [cli, 'apps', ...args, '--json'],
        { cwd, env, timeout: 30000 },
    );
    const result = JSON.parse(stdout);
    assert.equal(result.ok, true);
    return result.data;
};

test('the shipped CLI creates and previews a static App', { timeout: 90000 }, async () => {
    const project = await run(root, 'new', 'notes', '--starter', 'static');
    const info = await run(project.root, 'check');
    assert.equal(info.form, 'static');
    assert.equal(info.access, 'members');
    const child = spawn(process.execPath, [cli, 'apps', 'dev', '--json'], {
        cwd: project.root,
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
        const [chunk] = await Promise.race([
            once(child.stdout, 'data'),
            once(child, 'exit').then(() => {
                throw new Error('preview ended');
            }),
        ]);
        const { url } = JSON.parse(String(chunk));
        assert.equal(new URL(url).hostname, '127.0.0.1');
        assert.match(await (await fetch(url)).text(), /notes/);
        assert.equal((await fetch(url + '.works/works.yml')).status, 404);
        await writeFile(join(project.root, 'public', 'index.html'), 'live edit');
        assert.equal(await (await fetch(url)).text(), 'live edit');
    } finally {
        child.kill();
    }
});

test(
    'the generated container entry point starts and serves the health route',
    { timeout: 90000 },
    async () => {
        const project = await run(root, 'new', 'small');
        assert.equal((await run(project.root, 'check')).form, 'container');
        const listener = createServer();
        listener.listen(0, '127.0.0.1');
        await once(listener, 'listening');
        const { port } = listener.address();
        await new Promise((resolve) => listener.close(resolve));
        const child = spawn(process.execPath, ['server.mjs'], {
            cwd: project.root,
            env: { ...env, PORT: String(port), HOST: '127.0.0.1' },
            stdio: 'inherit',
        });
        const url = 'http://127.0.0.1:' + port;
        try {
            let ready;
            for (let i = 0; i < 100 && !ready; i++) {
                ready = await fetch(url + '/healthz').catch(() => undefined);
                if (!ready) await new Promise((resolve) => setTimeout(resolve, 100));
            }
            assert.equal(await ready.text(), 'ok\n');
            assert.match(await (await fetch(url)).text(), /small/);
            assert.equal((await fetch(url + '/server.mjs')).status, 404);
        } finally {
            child.kill();
        }
    },
);
