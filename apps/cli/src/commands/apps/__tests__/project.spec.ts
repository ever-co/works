import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkApp, initApp, newApp, readApp } from '../project';
import { preview } from '../preview';

const parent = () => mkdtemp(join(tmpdir(), 'works-app-'));

describe('local Apps', () => {
    it('compares access for one App without printing settings or recording a grant', async () => {
        const dir = await parent();
        await newApp('notes', { starter: 'static' }, dir);
        const root = join(dir, 'notes');
        const file = join(root, '.works', 'works.yml');
        const saved = await readFile(file, 'utf8');
        await writeFile(join(root, 'before.yml'), saved);
        await writeFile(
            file,
            saved.replace('default: members', 'default: public') +
                '  env: [{name: LABEL, value: dummy-label}]\n',
        );
        const options = { rights: true, previousDocument: 'before.yml' };
        const result = await checkApp(root, options);
        expect(result.data).toMatchObject({
            review: {
                source: 'documents',
                name: 'notes',
                expandedRights: true,
                previousRightsHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
            },
        });
        expect(JSON.stringify(result)).not.toContain('dummy-label');
        expect(result.message).toContain('No rights were granted');
        await expect(checkApp(root, { previousDocument: 'before.yml' })).rejects.toMatchObject({
            exitCode: 2,
        });
        await writeFile(join(root, 'before.yml'), saved.replace('notes', 'other'));
        await expect(checkApp(root, options)).rejects.toMatchObject({ exitCode: 2 });
    });

    it.each(['web', 'worker', 'tools', 'server-node', 'server-python', 'server-rust'])(
        'rejects invalid %s starter options before invoking another program',
        async (starter) => {
            const dir = await parent();
            const invalid = { code: 'invalid_input' };
            await expect(newApp('demo', { starter, public: true }, dir)).rejects.toMatchObject(
                invalid,
            );
            await expect(newApp('--help', { starter }, dir)).rejects.toMatchObject(invalid);
            await expect(newApp('x'.repeat(33), { starter }, dir)).rejects.toMatchObject(invalid);
            await expect(initApp('demo', { starter }, dir)).rejects.toMatchObject(invalid);
        },
    );

    it.each(['small', 'static'])(
        'creates, validates and previews %s without login',
        async (starter) => {
            const dir = await parent();
            await newApp('my-notes', { starter }, dir);
            const root = join(dir, 'my-notes');
            const result = await checkApp(root);
            expect(result.data).toMatchObject({
                name: 'my-notes',
                form: starter === 'small' ? 'container' : 'static',
                access: 'members',
            });
            await expect(newApp('my-notes', { starter }, dir)).rejects.toMatchObject({
                code: 'directory_unavailable',
            });
            const server = await preview(root, 0);
            const address = server.address();
            if (!address || typeof address === 'string') throw new Error();
            const url = 'http://127.0.0.1:' + address.port;
            try {
                expect(await (await fetch(url)).text()).toContain('my-notes');
                expect(await (await fetch(url + '/healthz')).text()).toBe('ok\n');
                expect((await fetch(url + '/.works/works.yml')).status).toBe(404);
                expect((await fetch(url + '/index.html', { method: 'PUT' })).status).toBe(405);
                await writeFile(join(root, 'public', 'index.html'), 'updated');
                expect(await (await fetch(url)).text()).toContain('updated');
            } finally {
                server.closeAllConnections();
                server.close();
            }
        },
    );

    it('can adopt a Dockerfile without changing it or replacing a manifest', async () => {
        const root = await parent();
        await writeFile(join(root, 'Dockerfile'), 'FROM scratch\n');
        await initApp('sample', { port: '8080' }, root);
        await expect(initApp('changed', {}, root)).rejects.toMatchObject({
            code: 'manifest_not_written',
        });
        const app = await readApp(root);
        expect(app.name).toBe('sample');
        expect(app.spec.components?.[0].port).toBe(8080);
        expect(await readFile(join(root, 'Dockerfile'), 'utf8')).toBe('FROM scratch\n');
    });

    it('keeps new files inside the selected project', async () => {
        const dir = await parent();
        await expect(newApp('../outside', {}, dir)).rejects.toMatchObject({ exitCode: 2 });
        await expect(newApp('aux', {}, dir)).rejects.toMatchObject({ exitCode: 2 });
        await expect(newApp('unsafe', { public: true }, dir)).rejects.toMatchObject({
            exitCode: 2,
        });
        await mkdir(join(dir, 'public'));
        await writeFile(join(dir, 'public', 'index.html'), 'local');
        const elsewhere = await parent();
        await symlink(elsewhere, join(dir, '.works'), 'junction');
        await expect(initApp('sample', { starter: 'static' }, dir)).rejects.toMatchObject({
            code: 'manifest_not_written',
        });
    });

    it('rejects invalid documents and keeps linked directories outside the preview', async () => {
        const dir = await parent();
        await newApp('page', { starter: 'static', public: true }, dir);
        const root = join(dir, 'page');
        expect((await readApp(root)).spec.access?.default).toBe('public');
        const outside = await parent();
        await writeFile(join(outside, 'notes.txt'), 'private notes');
        await symlink(outside, join(root, 'public', 'external'), 'junction');
        const server = await preview(root, 0);
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error();
        try {
            const response = await fetch(
                'http://127.0.0.1:' + address.port + '/external/notes.txt',
            );
            expect(response.status).toBe(404);
        } finally {
            server.closeAllConnections();
            server.close();
        }
        for (const text of [
            'a: 1\na: 2',
            'kind: app\nspec: { appSpecVersion: 999 }',
            'kind: app\nspec: &s { self: *s }',
            'kind: app\nspec: { bad: field }',
            'x'.repeat(262145),
        ]) {
            await writeFile(join(root, '.works', 'works.yml'), text);
            await expect(readApp(root)).rejects.toThrow();
        }
    });
});
