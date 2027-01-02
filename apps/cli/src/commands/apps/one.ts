import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { AppError } from './output';

// Capture the caller's environment at module initialization, before main loads the project .env.
// A project's settings cannot supply a publisher, redirect a deployment or receive a One key.
const workingDirectory = homedir();
const local: NodeJS.ProcessEnv = {};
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
    if (process.env[key]) local[key] = process.env[key];
}
const environment = { ...local };
if (process.env.ONE_APP_PUBLISHER_KEY)
    environment.ONE_APP_PUBLISHER_KEY = process.env.ONE_APP_PUBLISHER_KEY;
const workspaceEnvironment = { ...local };
for (const key of ['ONE_URL', 'ONE_API_KEY']) {
    if (process.env[key]) workspaceEnvironment[key] = process.env[key];
}

const installation = {
    local: environment,
    workspace: workspaceEnvironment,
    deployment: { ...environment, ...workspaceEnvironment },
};

async function execute(args: string[], env: NodeJS.ProcessEnv, quiet = false): Promise<number> {
    return new Promise<number>((resolveExit, reject) => {
        const child = spawn('ever-one', args, {
            cwd: workingDirectory,
            env,
            shell: false,
            stdio: quiet ? 'ignore' : 'inherit',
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
                new AppError('one_unavailable', 'Install ever-one on PATH to use this command.'),
            );
        });
        child.once('close', (code) => {
            cleanup();
            resolveExit(code ?? 1);
        });
    });
}

async function run(args: string[], env: NodeJS.ProcessEnv) {
    const exit = await execute(args, env);
    process.exitCode = exit === 6 ? 3 : exit;
}

export function runDraft(args: string[], repository: boolean) {
    if (
        repository &&
        (!workspaceEnvironment.ONE_URL?.trim() || !workspaceEnvironment.ONE_API_KEY?.trim())
    )
        throw new AppError(
            'one_workspace_required',
            'Set ONE_URL and ONE_API_KEY in your shell for the selected One workspace.',
            2,
        );
    return run(['app', 'draft', ...args], repository ? workspaceEnvironment : local);
}

export async function writeDraft(args: string[]) {
    // One recomputes the digest in this checkout and owns the exclusive write.
    // Its init command writes plain text. Keep Works JSON output machine-readable.
    const exit = await execute(['app', 'init', ...args], local, true);
    if (exit !== 0)
        throw new AppError(
            'draft_not_written',
            'Check for an existing document, then run works apps draft again in this folder and review the new digest.',
            exit === 2 ? 2 : 1,
        );
}

export function runInstall(args: string[], mode: keyof typeof installation) {
    return run(args, installation[mode]);
}

export function previewWithOne(root: string, port: number, json: boolean) {
    const args = ['dev', '--dir', resolve(root)];
    if (port) args.push('--port', String(port));
    if (json) args.push('--json');
    return run(args, local);
}

// Creation must run in the caller's directory. Resolve the product before
// changing directories so the OS cannot pick up a file from the checkout.
async function creator() {
    const executable = process.platform === 'win32' ? 'ever-one.exe' : 'ever-one';
    for (const dir of (local.PATH ?? '').split(delimiter)) {
        if (!isAbsolute(dir)) continue;
        const candidate = join(dir, executable);
        try {
            await access(candidate, constants.X_OK);
            if ((await stat(candidate)).isFile()) return candidate;
        } catch {
            // Continue to the next absolute PATH entry.
        }
    }
    throw new AppError('one_unavailable', 'Install ever-one with App starters on PATH.');
}

export const oneStarters = {
    web: 'worker',
    worker: 'worker',
    tools: 'worker',
    'server-node': 'container',
    'server-python': 'container',
    'server-rust': 'container',
} as const;

type OneStarter = keyof typeof oneStarters;

export function isOneStarter(value: string | undefined): value is OneStarter {
    return value !== undefined && Object.hasOwn(oneStarters, value);
}

export async function createWithOne(parent: string, name: string, starter: OneStarter) {
    const command = await creator();
    const result = await new Promise<number | null>((done, reject) => {
        const child = spawn(command, ['app', 'new', name, '--template', starter, '--no-git'], {
            cwd: resolve(parent),
            env: local,
            shell: false,
            stdio: 'ignore',
        });
        child.once('error', () =>
            reject(new AppError('one_unavailable', 'Could not start ever-one.')),
        );
        child.once('close', done);
    });
    if (result !== 0)
        throw new AppError(
            'starter_failed',
            'Check that the folder is new and ever-one supports --template ' + starter + '.',
        );
}
