import { mkdir, rm } from 'fs/promises';
import * as path from 'path';
import { isNativeError } from 'util/types';
import { Logger } from '@nestjs/common';

export type NpmPackageManifest = {
    name?: string;
    version: string;
    bin?: Record<string, string>;
    deprecated?: string;
    _integrity?: string;
    _resolved?: string;
};

type RegistryOptions = Record<string, unknown>;

interface RegistryClient {
    manifest(spec: string, opts?: RegistryOptions): Promise<NpmPackageManifest>;
    tarball(spec: string, opts?: RegistryOptions): Promise<Uint8Array>;
}

export interface NpmPackageClient {
    manifest(spec: string, opts?: RegistryOptions): Promise<NpmPackageManifest>;
    /** Replaces the content of `dest` with the package. Nothing is written before its integrity is verified. */
    extract(spec: string, dest: string, opts?: RegistryOptions): Promise<void>;
}

interface PackageEntry {
    path: string;
    mode?: number;
}

/** Packages come from the registry only. Decision record 003 says why `pacote` must not get anything else. */
const REGISTRY_ONLY: RegistryOptions = {
    allowDirectory: 'none',
    allowFile: 'none',
    allowGit: 'none',
    allowRemote: 'none',
};

const READ_WRITE = 0o666;
const EXECUTABLE = 0o111;

const logger = new Logger('NpmPackageClient');

/**
 * `pacote` resolves, downloads and verifies a package, and our own `tar` unpacks it.
 * `pacote.extract` is avoided because `pacote` still depends on `tar` 7. See decision record 003.
 */
export async function loadNpmPackageClient(): Promise<NpmPackageClient> {
    const mod: { default?: RegistryClient } & RegistryClient = await import('pacote');
    const registry = mod.default ?? mod;

    return {
        manifest: (spec, opts) => registry.manifest(spec, { ...opts, ...REGISTRY_ONLY }),
        extract: async (spec, dest, opts) => {
            const registryOptions = { ...opts, ...REGISTRY_ONLY };
            const manifest = await registry.manifest(spec, registryOptions);
            const tarball = await registry.tarball(spec, registryOptions);
            const executables = Object.values(manifest.bin ?? {});
            await rm(dest, { recursive: true, force: true });
            await mkdir(dest, { recursive: true });
            await unpack(tarball, dest, executables);
        },
    };
}

/** Follows npm's own rules for unpacking, so an installed package looks the same as before. */
async function unpack(tarball: Uint8Array, dest: string, executables: string[]): Promise<void> {
    const { extract } = await import('tar');
    const npmIgnores = new Set<string>();
    const missingFiles: string[] = [];

    await extract({
        input: tarball,
        cwd: path.resolve(dest),
        strip: 1,
        noMtime: true,
        preserveOwner: false,
        filter: (_path, entry) => {
            const isFile = /File$/.test(entry.type);
            if (!isFile) return false;

            entry.mode = fileMode(entry, executables);
            return keepWithNpmIgnoreName(entry, npmIgnores);
        },
        onwarn: (code, message, data) => {
            if (isFileLost(code, data)) missingFiles.push(message);
            else logger.warn(`${code}: ${message}`);
        },
    });

    if (missingFiles.length > 0) {
        throw new Error(
            `The package is incomplete: ${missingFiles.length} of its files could not be unpacked. ` +
                `First reason: ${missingFiles[0]}`,
        );
    }
}

/**
 * `tar` goes on after a file it could not write or read, and only warns. A failed write comes with
 * the error itself. A file left out on purpose, such as one above the folder, comes without one.
 */
function isFileLost(warning: string, data: unknown): boolean {
    const isDamaged = warning === 'TAR_ENTRY_INVALID';
    const isNotWritten = isNativeError(data);
    return isDamaged || isNotWritten;
}

function fileMode(entry: PackageEntry, executables: string[]): number {
    const pathInPackage = entry.path.replace(/^[^\\/]*\//, '');
    const mode = (entry.mode ?? 0) | READ_WRITE;
    return executables.includes(pathInPackage) ? mode | EXECUTABLE : mode;
}

/** npm stores a `.gitignore` as `.npmignore`, unless the package has its own `.npmignore`. */
function keepWithNpmIgnoreName(entry: PackageEntry, npmIgnores: Set<string>): boolean {
    const name = path.posix.basename(entry.path);
    if (name === '.npmignore') npmIgnores.add(entry.path);
    if (name !== '.gitignore') return true;

    const npmIgnorePath = entry.path.replace(/\.gitignore$/, '.npmignore');
    if (npmIgnores.has(npmIgnorePath)) return false;

    entry.path = npmIgnorePath;
    return true;
}
