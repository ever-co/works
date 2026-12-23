import { execFile } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs/promises';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { gunzipSync, gzipSync } from 'zlib';
import { create, WriteEntry } from 'tar';
import type { AgentPluginAllowlistService } from '../../agent-plugins/allowlist.service';
import { AgentPluginNpmSource } from '../../agent-plugins/npm-source';
import type { PluginRepository } from '../../plugins/repositories/plugin.repository';
import { PluginInstallerService } from '../../plugins/services/plugin-installer.service';
import { loadNpmPackageClient } from '../npm-package-client';

const PACKAGE_NAME = '@ever-works/demo-plugin';
const VERSION = '1.2.3';
const SPEC = `${PACKAGE_NAME}@${VERSION}`;
const BIN = { demo: './bin/demo.js' };

let cache: string;

/** jest cannot load the ES modules `pacote` depends on, so the real one runs in a Node process of its own. */
async function mockPacote(method: string, spec: string, opts?: object): Promise<Buffer> {
    const script = `
        const [method, spec, opts] = process.argv.slice(1);
        require('pacote')[method](spec, JSON.parse(opts)).then((result) => {
            process.stdout.write(Buffer.isBuffer(result) ? result : JSON.stringify(result));
        });
    `;
    const args = ['-e', script, method, spec, JSON.stringify({ ...opts, cache })];
    const { stdout } = await promisify(execFile)(process.execPath, args, {
        cwd: __dirname,
        encoding: 'buffer',
    });
    return stdout;
}

jest.mock('pacote', () => ({
    manifest: async (spec: string, opts?: object) => {
        const manifest = await mockPacote('manifest', spec, opts);
        return JSON.parse(manifest.toString());
    },
    tarball: (spec: string, opts?: object) => mockPacote('tarball', spec, opts),
}));

const itOnPosix = process.platform === 'win32' ? it.skip : it;

/** Real packages from a registry on 127.0.0.1, with the real `pacote` and `tar`. */
describe('loadNpmPackageClient', () => {
    let root: string;
    let server: Server | null;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'npm-package-client-'));
        server = null;
        cache = path.join(root, 'cache');
    });

    afterEach(async () => {
        if (server) await new Promise((resolve) => server!.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    async function pack(entries: WriteEntry[]): Promise<Buffer> {
        const file = path.join(root, 'package.tgz');
        await create({ file, gzip: true }, entries);
        return fs.readFile(file);
    }

    function file(entryPath: string, content: string, mode = 0o644): WriteEntry {
        return new WriteEntry({ path: entryPath, mode }, content);
    }

    function pluginFiles(): WriteEntry[] {
        return [
            file('package/package.json', JSON.stringify({ name: PACKAGE_NAME, version: VERSION })),
            file('package/dist/index.js', 'module.exports = { answer: 42 };'),
            file('package/bin/demo.js', '#!/usr/bin/env node'),
            file('package/.gitignore', 'node_modules'),
        ];
    }

    /** Serves `served`, announced with the checksum of `announced`. */
    async function startRegistry(served: Buffer, announced = served): Promise<string> {
        server = createServer((request, response) => {
            if (request.url!.endsWith('.tgz')) {
                response.end(served);
                return;
            }
            const { port } = server!.address() as AddressInfo;
            const integrity = `sha512-${createHash('sha512').update(announced).digest('base64')}`;
            const tarball = `http://127.0.0.1:${port}/demo-plugin.tgz`;
            const manifest = {
                name: PACKAGE_NAME,
                version: VERSION,
                bin: BIN,
                dist: { tarball, integrity },
            };
            response.setHeader('content-type', 'application/json');
            response.end(
                JSON.stringify({
                    name: PACKAGE_NAME,
                    'dist-tags': { latest: VERSION },
                    versions: { [VERSION]: manifest },
                }),
            );
        });
        await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        return `http://127.0.0.1:${port}/`;
    }

    async function emptyDir(): Promise<string> {
        return fs.mkdtemp(path.join(root, 'dest-'));
    }

    async function filesIn(dir: string): Promise<string[]> {
        const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true });
        return entries
            .filter((entry) => !entry.isDirectory())
            .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
            .map((name) => name.split(path.sep).join('/'))
            .sort();
    }

    it('installs a code plugin that Node can load', async () => {
        const registryUrl = await startRegistry(await pack(pluginFiles()));
        const updateInstallState = jest.fn(async () => null);
        const plugins = {
            findByPluginId: jest.fn(async () => null),
            updateInstallState,
        } as unknown as PluginRepository;
        const installer = new PluginInstallerService(
            { distributionMode: 'dynamic', installDir: path.join(root, 'plugins'), registryUrl },
            plugins,
            null,
        );

        const result = await installer.install({
            pluginId: 'demo-plugin',
            packageName: PACKAGE_NAME,
            version: VERSION,
        });

        expect(result.version).toBe(VERSION);
        expect(require(path.join(result.installPath, 'dist/index.js'))).toEqual({ answer: 42 });
        expect(updateInstallState).toHaveBeenCalledWith(
            'demo-plugin',
            'installed',
            expect.objectContaining({ installedVersion: VERSION, integrity: result.integrity }),
        );
    });

    it('leaves no trace of a code plugin that is incomplete', async () => {
        const incomplete = [...pluginFiles(), file(`package/${'a'.repeat(300)}.js`, '')];
        const registryUrl = await startRegistry(await pack(incomplete));
        const updateInstallState = jest.fn(async () => null);
        const plugins = {
            findByPluginId: jest.fn(async () => null),
            updateInstallState,
        } as unknown as PluginRepository;
        const installDir = path.join(root, 'plugins');
        const installer = new PluginInstallerService(
            { distributionMode: 'dynamic', installDir, registryUrl },
            plugins,
            null,
        );

        const installation = installer.install({
            pluginId: 'demo-plugin',
            packageName: PACKAGE_NAME,
            version: VERSION,
        });

        await expect(installation).rejects.toThrow('The package is incomplete');
        expect(await filesIn(installDir)).toEqual([]);
        expect(updateInstallState).toHaveBeenLastCalledWith(
            'demo-plugin',
            'error',
            expect.anything(),
        );
    });

    it('fetches an Agent Plugins package', async () => {
        const registry = await startRegistry(await pack(pluginFiles()));
        const allowlist = {
            check: jest.fn(async () => ({ allowed: true })),
        } as unknown as AgentPluginAllowlistService;
        const destDir = path.join(root, 'agent-plugin');

        const result = await new AgentPluginNpmSource(allowlist).acquire({
            packageName: PACKAGE_NAME,
            version: VERSION,
            destDir,
            registry,
        });

        expect(result.version).toBe(VERSION);
        expect(await filesIn(destDir)).toEqual([
            '.npmignore',
            'bin/demo.js',
            'dist/index.js',
            'package.json',
        ]);
    });

    it('reads packages from the registry only', async () => {
        const client = await loadNpmPackageClient();
        const folder = await emptyDir();

        const lookup = client.manifest(`${PACKAGE_NAME}@file:${folder}`);

        await expect(lookup).rejects.toThrow('packages of type "directory" have been disabled');
    });

    describe('unpacking', () => {
        async function unpack(entries: WriteEntry[]): Promise<string> {
            const registry = await startRegistry(await pack(entries));
            const dest = await emptyDir();
            const client = await loadNpmPackageClient();
            await client.extract(SPEC, dest, { registry });
            return dest;
        }

        it('writes nothing when the download does not match its checksum', async () => {
            const announced = await pack(pluginFiles());
            const served = await pack([...pluginFiles(), file('package/extra.js', '')]);
            const registry = await startRegistry(served, announced);
            const dest = await emptyDir();
            const client = await loadNpmPackageClient();

            const extraction = client.extract(SPEC, dest, { registry });

            await expect(extraction).rejects.toThrow('EINTEGRITY');
            expect(await filesIn(dest)).toEqual([]);
        });

        it('refuses a package that was cut off while it was compressed', async () => {
            const packed = await pack(pluginFiles());
            const half = Math.floor(packed.length / 2);
            const registry = await startRegistry(packed.subarray(0, half));
            const client = await loadNpmPackageClient();

            const extraction = client.extract(SPEC, await emptyDir(), { registry });

            await expect(extraction).rejects.toThrow('unexpected end of file');
        });

        it('refuses a package that was cut off inside a file', async () => {
            const archive = gunzipSync(await pack(pluginFiles()));
            const insideFirstFile = 520;
            const registry = await startRegistry(gzipSync(archive.subarray(0, insideFirstFile)));
            const client = await loadNpmPackageClient();

            const extraction = client.extract(SPEC, await emptyDir(), { registry });

            await expect(extraction).rejects.toThrow('Truncated input');
        });

        it('replaces what was in the folder', async () => {
            const registry = await startRegistry(await pack([file('package/new.js', '')]));
            const dest = await emptyDir();
            await fs.writeFile(path.join(dest, 'old.js'), '');
            const client = await loadNpmPackageClient();

            await client.extract(SPEC, dest, { registry });

            expect(await filesIn(dest)).toEqual(['new.js']);
        });

        it('leaves out a file above the folder', async () => {
            const dest = await unpack([
                file('package/index.js', ''),
                file('package/../../outside.js', ''),
                file('package/dist/../../../outside.js', ''),
            ]);

            expect(await filesIn(dest)).toEqual(['index.js']);
            expect(await fs.readdir(root)).not.toContain('outside.js');
        });

        it('fails when a file cannot be written', async () => {
            const tooLong = `${'a'.repeat(300)}.js`;

            const extraction = unpack([
                file('package/index.js', ''),
                file(`package/${tooLong}`, ''),
            ]);

            await expect(extraction).rejects.toThrow('incomplete: 1 of its files');
        });

        it('fails when a file of the package is damaged', async () => {
            const packed = await pack([file('package/index.js', ''), file('package/lost.js', '')]);
            const archive = gunzipSync(packed);
            const secondHeader = 512;
            archive.write('damaged', secondHeader);
            const registry = await startRegistry(gzipSync(archive));
            const client = await loadNpmPackageClient();

            const extraction = client.extract(SPEC, await emptyDir(), { registry });

            await expect(extraction).rejects.toThrow('incomplete: 1 of its files');
        });

        it('keeps a file with an absolute path inside the folder', async () => {
            const outside = path.join(root, 'outside.js').split(path.sep).join('/');

            const dest = await unpack([file(outside, ''), file(`package/${outside}`, '')]);

            const files = await filesIn(dest);
            expect(files.length).toBeGreaterThan(0);
            expect(files.every((name) => name.endsWith('/outside.js'))).toBe(true);
            expect(await fs.readdir(root)).not.toContain('outside.js');
        });

        it('creates no links, and writes no file through one', async () => {
            const other = path.join(root, 'other');
            await fs.mkdir(other);

            const dest = await unpack([
                file('package/index.js', ''),
                new WriteEntry({ path: 'package/linked', type: 'SymbolicLink', linkpath: other }),
                file('package/linked/file.js', ''),
                new WriteEntry({
                    path: 'package/copy.js',
                    type: 'Link',
                    linkpath: 'package/index.js',
                }),
            ]);

            expect(await filesIn(dest)).toEqual(['index.js', 'linked/file.js']);
            expect(await fs.readdir(other)).toEqual([]);
        });

        it('creates no devices and no pipes', async () => {
            const dest = await unpack([
                file('package/index.js', ''),
                new WriteEntry({ path: 'package/char', type: 'CharacterDevice' }),
                new WriteEntry({ path: 'package/block', type: 'BlockDevice' }),
                new WriteEntry({ path: 'package/pipe', type: 'FIFO' }),
            ]);

            expect(await filesIn(dest)).toEqual(['index.js']);
        });

        it('stops a package that grows far beyond its download', async () => {
            const zeros = '\0'.repeat(20 * 1024 * 1024);

            const extraction = unpack([file('package/zeros.bin', zeros)]);

            await expect(extraction).rejects.toThrow(/ratio/i);
        });

        it('unpacks a package with many files', async () => {
            // `tar` writes 16 files at one time.
            const names = Array.from({ length: 40 }, (_, index) => `dist/${index % 5}/${index}.js`);

            const dest = await unpack(names.map((name) => file(`package/${name}`, name)));

            expect(await filesIn(dest)).toEqual(names.sort());
        });

        it('stores a .gitignore as .npmignore', async () => {
            const dest = await unpack([file('package/.gitignore', 'node_modules')]);

            expect(await filesIn(dest)).toEqual(['.npmignore']);
        });

        it('keeps the .npmignore a package brings itself', async () => {
            const dest = await unpack([
                file('package/.npmignore', 'own'),
                file('package/.gitignore', 'other'),
            ]);

            expect(await filesIn(dest)).toEqual(['.npmignore']);
            expect(await fs.readFile(path.join(dest, '.npmignore'), 'utf8')).toBe('own');
        });

        itOnPosix('makes only programs executable and sets no special mode', async () => {
            const dest = await unpack([
                file('package/bin/demo.js', '#!/usr/bin/env node'),
                file('package/index.js', '', 0o600),
                file('package/special.js', '', 0o6644),
            ]);

            const program = await fs.stat(path.join(dest, 'bin/demo.js'));
            const library = await fs.stat(path.join(dest, 'index.js'));
            const special = await fs.stat(path.join(dest, 'special.js'));
            expect(program.mode & 0o700).toBe(0o700);
            expect(library.mode & 0o7111).toBe(0);
            expect(special.mode & 0o7111).toBe(0);
        });
    });
});
