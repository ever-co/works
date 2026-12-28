import { Command } from 'commander';
import chalk from 'chalk';
import { plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { resolveTaskId } from './tasks';

interface DiffFile {
    path: string;
    status: string;
    previousPath?: string;
    additions: number;
    deletions: number;
    patch?: string;
}

interface TaskDiff {
    prNumber: number | null;
    prUrl: string | null;
    branchRef: string | null;
    baseRef: string | null;
    diff: {
        files: DiffFile[];
        truncated: boolean;
        totalFiles: number;
        totalAdditions: number;
        totalDeletions: number;
    };
}

function colorLine(line: string): string {
    if (line.startsWith('+')) {
        return chalk.green(line);
    }
    if (line.startsWith('-')) {
        return chalk.red(line);
    }
    if (line.startsWith('@@')) {
        return chalk.cyan(line);
    }
    return line;
}

/** The lines `git apply` needs in front of a patch, which the platform leaves out. */
function headerOf(file: DiffFile): string[] {
    const before = file.previousPath ?? file.path;
    const lines = [`diff --git a/${before} b/${file.path}`];
    let from = `a/${before}`;
    let to = `b/${file.path}`;
    if (file.status === 'added') {
        lines.push('new file mode 100644');
        from = '/dev/null';
    }
    if (file.status === 'removed') {
        lines.push('deleted file mode 100644');
        to = '/dev/null';
    }
    if (file.status === 'renamed') {
        lines.push(`rename from ${before}`, `rename to ${file.path}`);
    }
    if (file.patch) {
        lines.push(`--- ${from}`, `+++ ${to}`);
    }
    return lines;
}

/** A patch in a file keeps every byte; on the screen it must not move the cursor. */
function forOutput(text: string): string {
    if (process.stdout.isTTY) {
        return plainText(text);
    }
    return text;
}

/** Without its lines only a rename says everything: `git apply` stumbles over any other header. */
function isInPatch({ patch, status }: DiffFile): boolean {
    return Boolean(patch) || status === 'renamed';
}

function printFile(file: DiffFile): void {
    console.log(chalk.bold(forOutput(headerOf(file).join('\n'))));
    if (file.patch) {
        const lines = forOutput(file.patch).split('\n');
        console.log(lines.map(colorLine).join('\n'));
    }
}

function printLeftOut(files: DiffFile[]): void {
    if (files.length === 0) {
        return;
    }
    const paths = files.map(({ path }) => `  ${plainText(path)}`).join('\n');
    console.error(
        chalk.yellow(`Changed, but not in this patch (binary, empty or too large):\n${paths}`),
    );
}

/** The patch goes to standard output alone, so `works task diff T-12 > change.patch` works. */
function printDiff({ diff, prUrl, branchRef, baseRef }: TaskDiff): void {
    diff.files.filter(isInPatch).forEach(printFile);
    const totals = `${diff.totalFiles} files, +${diff.totalAdditions} -${diff.totalDeletions}`;
    console.error(chalk.gray(`\n${totals} (${baseRef} ← ${branchRef})`));
    printLeftOut(diff.files.filter((file) => !isInPatch(file)));
    if (diff.truncated) {
        const place = prUrl ?? 'the branch in your Git host';
        console.error(chalk.yellow(`This is not the whole change. See ${place}.`));
    }
}

async function loadDiff(reference: string): Promise<TaskDiff> {
    const id = await resolveTaskId(reference);
    return fleetRequest<TaskDiff>({ method: 'GET', path: `/tasks/${id}/diff` });
}

const command = new Command('diff')
    .description('Print what a Task changed: its pull request, or its branch')
    .argument('<task>', 'Its number, like T-12, or its id');

export const diffCommand = addJsonOption(command).action(
    async (reference: string, options: ScriptOptions) => {
        await runPlatformCommand(options, () => loadDiff(reference), printDiff);
    },
);
