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
    if (/\/(?:\.{0,2})$/.test(repo)) usage('Supply a GitHub repository name.');
    return repo;
}

function releaseUrl(input: string) {
    const tagPath = '/releases/tag/';
    const at = input.indexOf(tagPath);
    if (at === -1) return githubRepo(input);
    const tag = input.slice(at + tagPath.length);
    if (!/^[A-Za-z0-9][A-Za-z0-9_.+-]{0,127}$/.test(tag)) usage('Invalid GitHub release tag.');
    return githubRepo(input.slice(0, at)) + tagPath + tag;
}

interface Options {
    digest?: string;
    via?: string;
    publisherKey?: string;
    releaseFile?: string;
    target?: string;
    dryRun?: boolean;
    local?: boolean;
    json?: boolean;
}

/** One verifies the release, selects the target and owns its stdout. Never fall back to source. */
export async function installRelease(url: string, options: Options): Promise<void> {
    if (options.via !== 'one') usage('Select the release installer explicitly with --via one.');
    if (!options.publisherKey)
        usage('Pass --publisher-key with a trusted key obtained separately.');
    if (options.target && options.local) usage('Choose one of --local or --target.');
    if (options.target && !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(options.target))
        usage('Invalid target.');
    const args = ['install', releaseUrl(url), '--publisher-key', resolve(options.publisherKey)];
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

    // Keep platform credentials, dotenv variables and shell startup hooks out of the child.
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
    ]) {
        if (process.env[key]) environment[key] = process.env[key];
    }
    const exit = await new Promise<number>((resolveExit, reject) => {
        const child = spawn('ever-one', args, {
            cwd: homedir(),
            env: environment,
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
