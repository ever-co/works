import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { AppError, usage } from './output';

export function githubRepo(value: string) {
    if (
        !/^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}\/?$/.test(
            value,
        )
    ) {
        usage('Supply an HTTPS GitHub repository URL without credentials, query, tag or fragment.');
    }
    const repo = value.replace(/\/$/, '').replace(/\.git$/, '');
    if (repo.endsWith('/') || repo.endsWith('.') || repo.endsWith('.git'))
        usage('Supply a GitHub repository name.');
    return repo;
}

function releaseUrl(input: string) {
    const tagPath = '/releases/tag/';
    const at = input.indexOf(tagPath);
    if (at === -1) return githubRepo(input);
    const tag = input.slice(at + tagPath.length).replace(/\/$/, '');
    if (!/^[A-Za-z0-9][A-Za-z0-9_.+-]{0,127}$/.test(tag) || tag.includes('..') || tag.endsWith('.'))
        usage('Invalid GitHub release tag.');
    return githubRepo(input.slice(0, at)) + tagPath + tag;
}

interface Options {
    digest?: string;
    via?: string;
    publisherKey?: string;
    rememberPublisher?: boolean;
    requireAssetDigest?: boolean;
    releaseFile?: string;
    target?: string;
    dryRun?: boolean;
    local?: boolean;
    json?: boolean;
}

// Capture the caller's environment at module initialization, before main loads the project .env.
// A project's settings cannot supply a publisher, redirect a deployment or receive a One key.
const workingDirectory = homedir();
const environment: NodeJS.ProcessEnv = {};
for (const key of [
    'PATH',
    'SystemRoot',
    'HOME',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'TMPDIR',
    'TMP',
    'TEMP',
    'LANG',
    'TERM',
    'ONE_APP_PUBLISHER_KEY',
]) {
    if (process.env[key]) environment[key] = process.env[key];
}
const targetEnvironment = { ...environment };
for (const key of ['ONE_URL', 'ONE_API_KEY']) {
    if (process.env[key]) targetEnvironment[key] = process.env[key];
}

/** One verifies the release, selects the target and owns its stdout. Never fall back to source. */
export async function installRelease(url: string, options: Options): Promise<void> {
    if (options.via !== 'one') usage('Select the release installer explicitly with --via one.');
    if (options.publisherKey === '' || options.releaseFile === '')
        usage('Supply a nonempty file path.');
    if (options.rememberPublisher && (!options.publisherKey || options.target || options.dryRun))
        usage('Use --remember-publisher with --publisher-key on a local install only.');
    if (options.requireAssetDigest && options.releaseFile)
        usage('GitHub asset verification requires an online release. Omit --release-file.');
    if (options.target && options.local) usage('Choose one of --local or --target.');
    if (options.target !== undefined && !/^tgt_[a-zA-Z0-9_-]{1,124}$/.test(options.target))
        usage('Supply a One target ID starting with tgt_.');
    const args = ['install', releaseUrl(url)];
    if (options.publisherKey) args.push('--publisher-key', resolve(options.publisherKey));
    if (options.rememberPublisher) args.push('--remember-publisher');
    if (options.requireAssetDigest) args.push('--require-asset-digest');
    if (options.digest !== undefined) {
        if (!/^sha256:[a-f0-9]{64}$/.test(options.digest))
            usage('Supply a sha256: package digest.');
        args.push('--digest', options.digest);
    }
    if (options.releaseFile) args.push('--release-file', resolve(options.releaseFile));
    if (options.target) args.push('--target', options.target);
    if (options.local) args.push('--local');
    if (options.dryRun) args.push('--dry-run');
    if (options.json) args.push('--json');

    const exit = await new Promise<number>((resolveExit, reject) => {
        const child = spawn('ever-one', args, {
            cwd: workingDirectory,
            env: options.target ? targetEnvironment : environment,
            shell: false,
            stdio: 'inherit',
        });
        const interrupt = () => child.kill('SIGINT');
        const terminate = () => child.kill('SIGTERM');
        const cleanup = () => {
            process.off('SIGINT', interrupt);
            process.off('SIGTERM', terminate);
        };
        process.once('SIGINT', interrupt);
        process.once('SIGTERM', terminate);
        child.once('error', () => {
            cleanup();
            reject(
                new AppError(
                    'one_unavailable',
                    'Install ever-one on PATH to install a signed release.',
                ),
            );
        });
        child.once('close', (code) => {
            cleanup();
            resolveExit(code ?? 1);
        });
    });
    process.exitCode = exit === 6 ? 3 : exit;
}
