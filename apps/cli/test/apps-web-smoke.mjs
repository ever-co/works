/** Run against a packaged Linux One CLI with its supported worker runtime. No network service required. */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
test(
    'create an editable web App, check it in Works and serve it using One',
    { timeout: 180000, skip: process.platform !== 'linux' || process.arch !== 'x64' },
    async () => {
        const home = await mkdtemp(join(tmpdir(), 'works web '));
        const name = 'travel-log';
        const folder = join(home, name);
        const env = {
            PATH: process.env.PATH,
            HOME: home,
            USERPROFILE: home,
            EVER_WORKS_SCOPE_SLUG: 'invalid scope',
        };
        const run = (cwd, args) =>
            promisify(execFile)(process.execPath, [cli, 'apps', ...args, '--json'], {
                cwd,
                env,
                timeout: 30000,
            });
        const create = ['new', name, '--starter', 'web'];
        await assert.rejects(
            run(home, [...create, '--public']),
            (e) => JSON.parse(e.stdout).error.code === 'invalid_input',
        );
        const outcome = JSON.parse((await run(home, create)).stdout);
        assert.equal(outcome.data.name, name);
        assert.equal(outcome.data.runtime, 'one');
        assert.equal(outcome.next.command, 'cd travel-log && works apps dev --via one');
        const config = join(folder, '.works', 'works.yml');
        const initial = await readFile(config);
        await assert.rejects(
            run(home, create),
            (e) => JSON.parse(e.stdout).error.code === 'starter_failed',
        );
        assert.deepEqual(await readFile(config), initial);
        assert.equal(JSON.parse((await run(folder, ['check'])).stdout).data.form, 'worker');
        for (const previous of [[], ['--previous-document', config]]) {
            const args = ['check', '--rights', ...previous];
            const works = JSON.parse((await run(folder, args)).stdout).data.review;
            const one = await promisify(execFile)('ever-one', ['app', ...args, '--json'], {
                cwd: folder,
                env,
                timeout: 30000,
            });
            assert.deepEqual(works, JSON.parse(one.stdout).review);
        }
        await assert.rejects(
            run(folder, ['dev']),
            (e) => JSON.parse(e.stdout).error.code === 'unsupported_preview',
        );
        await assert.rejects(
            run(folder, ['dev', '--via', 'unknown']),
            (e) => JSON.parse(e.stdout).error.code === 'invalid_input',
        );
        await writeFile(
            join(folder, '.env'),
            'ONE_APP_WORKERD=/untrusted/project/binary\nONE_URL=https://example.invalid\n',
        );
        const child = spawn(process.execPath, [cli, 'apps', 'dev', '--via', 'one', '--json'], {
            cwd: folder,
            env,
            stdio: ['ignore', 'pipe', 'inherit'],
        });
        const done = once(child, 'exit');
        const lines = createInterface({ input: child.stdout });
        try {
            const [line] = await Promise.race([
                once(lines, 'line', { signal: AbortSignal.timeout(60000) }),
                done.then(() => {
                    throw new Error('The preview stopped before reporting readiness.');
                }),
            ]);
            const report = JSON.parse(line);
            assert.equal(report.status, 'serving');
            assert.equal(report.gateway, 'local');
            assert.deepEqual(report.localStores, ['DB']);
            assert.equal(report.outbound, 'disabled');
            assert.ok(report.peopleUrl);
            for (const person of ['Visitor', 'Ana']) {
                if (person === 'Ana')
                    await promisify(execFile)('ever-one', ['dev', 'as', person], {
                        cwd: folder,
                        env,
                        timeout: 15000,
                    });
                // Run the known starter's gateway test explicitly, only in this test fixture.
                await promisify(execFile)(process.execPath, ['tests/gateway.mjs', person], {
                    cwd: folder,
                    env: { ...env, EVER_ENVIRONMENT: 'local', EVER_APP_URL: report.url },
                    timeout: 15000,
                });
            }
        } finally {
            lines.close();
            if (child.exitCode === null) child.kill('SIGINT');
            const [code] = await done;
            assert.equal(code, 0);
        }
    },
);

test(
    'compare local permission reports without App code or worker bindings',
    { timeout: 180000 },
    async () => {
        const home = await mkdtemp(join(tmpdir(), 'app review '));
        const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home };
        const run = async (command, args) => {
            const { stdout } = await promisify(execFile)(command, args, {
                cwd: home,
                env,
                timeout: 30000,
            });
            assert.ok(!stdout.includes('dummy-input'));
            return JSON.parse(stdout);
        };
        const document = join(home, '.works', 'works.yml');
        const before = join(home, 'before.yml');
        await mkdir(join(home, '.works'));
        const base = `version: 2
kind: app
name: quick
spec:
  appSpecVersion: 2
  runtime:
    form: worker
    worker:
      entry: dist/index.js
      compatibilityDate: '2026-01-01'
      nodeCompatibility: false
`;
        const cases = [
            '',
            '  access: {default: public}',
            '  access: {default: members}',
            '  env: [{name: TEXT, value: dummy-input}]',
            '  env: [{name: SAMPLE_TOKEN, secret: true, prompt: {description: dummy-input, required: true}}]',
            '  ai: {classes: [{name: chat, purpose: draft}]}',
            '  needs: [{type: keyValue, name: kv, consistency: strong}]',
            '  tools: {openapi: ./openapi.yml, include: [listNotes]}',
        ];
        let prior = cases.at(-1);
        for (const extra of cases) {
            await writeFile(document, base + extra + '\n');
            await writeFile(before, base + prior + '\n');
            for (const previous of [[], ['--previous-document', before]]) {
                const args = ['check', '--rights', '--json', ...previous];
                const works = await run(process.execPath, [cli, 'apps', ...args]);
                const one = await run('ever-one', ['app', ...args]);
                assert.deepEqual(works.data.review, one.review);
            }
            prior = extra;
        }
    },
);
