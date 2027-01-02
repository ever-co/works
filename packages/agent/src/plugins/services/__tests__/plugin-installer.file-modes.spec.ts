import { execFile } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { create, WriteEntry } from 'tar';
import { promisify } from 'util';
import type { PluginRepository } from '../../repositories/plugin.repository';
import { PluginInstallerService } from '../plugin-installer.service';

const mockManifest = {
    version: '1.2.3',
    bin: { demo: 'bin/demo.js' },
    _integrity: 'sha512-demo',
};
let mockTarball: Buffer;

jest.mock('pacote', () => ({
    manifest: async () => mockManifest,
    tarball: async () => mockTarball,
}));

const SPECIAL_MODES = 0o7000;
const EXECUTABLE = 0o111;

/** Windows has no such file modes. */
const itOnPosix = process.platform === 'win32' ? it.skip : it;

describe('PluginInstallerService file modes', () => {
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'plugin-file-modes-'));
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true });
    });

    async function pack(entries: WriteEntry[]): Promise<Buffer> {
        const file = path.join(root, 'package.tgz');
        await create({ file, gzip: true }, entries);
        return fs.readFile(file);
    }

    async function installDemoPlugin(): Promise<string> {
        const plugins = { updateInstallState: jest.fn() } as unknown as PluginRepository;
        const options = { distributionMode: 'dynamic', installDir: root } as const;
        const installer = new PluginInstallerService(options, plugins, null);
        const result = await installer.install({ pluginId: 'demo', version: '1.2.3' });
        return result.installPath;
    }

    itOnPosix('makes only the program executable and sets no special mode', async () => {
        const manifest = JSON.stringify({ name: '@ever-works/demo-plugin', version: '1.2.3' });
        const program = '#!/usr/bin/env node\nconsole.log("demo runs");\n';
        mockTarball = await pack([
            new WriteEntry({ path: 'package/package.json', mode: 0o644 }, manifest),
            new WriteEntry({ path: 'package/bin/demo.js', mode: 0o4644 }, program),
            new WriteEntry({ path: 'package/library.js', mode: 0o6644 }, program),
        ]);

        const installPath = await installDemoPlugin();

        const programPath = path.join(installPath, 'bin/demo.js');
        const libraryPath = path.join(installPath, 'library.js');
        const programMode = (await fs.stat(programPath)).mode;
        const libraryMode = (await fs.stat(libraryPath)).mode;
        expect(programMode & SPECIAL_MODES).toBe(0);
        expect(libraryMode & SPECIAL_MODES).toBe(0);
        expect(libraryMode & EXECUTABLE).toBe(0);

        const run = await promisify(execFile)(programPath);
        expect(run.stdout).toBe('demo runs\n');
        await expect(promisify(execFile)(libraryPath)).rejects.toMatchObject({ code: 'EACCES' });
    });
});
