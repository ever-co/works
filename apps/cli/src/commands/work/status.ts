import { Command } from 'commander';
import chalk from 'chalk';
import ora, { type Ora } from 'ora';
import { getDynamicStepText } from '@ever-works/cli-shared';
import { getApiService } from '../../services/api.service';
import {
    addJsonOption,
    CommandRefusal,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { followGeneration, type GenerationEnd } from './generation';
import { addWorkArgument, runOnWork, type WorkContext } from './open-work';
import type { Work } from './work-prompt.service';
import { describeWork } from './works';

interface StatusOptions extends ScriptOptions {
    wait?: boolean;
}

/** What a shell reports for a command that was stopped with Ctrl+C. */
const INTERRUPTED = 130;

/**
 * Ctrl+C ends the watching, never the generation. With `--wait` the end is then unknown, so the
 * next command of a script must not take it for a success.
 */
function stopOnInterrupt(spinner: Ora, print: Print, isEndExpected: boolean): void {
    process.on('SIGINT', () => {
        spinner.stop();
        print(chalk.yellow('\n\n⚠ Status check cancelled by user.'));
        let exitCode = 0;
        if (isEndExpected) {
            exitCode = INTERRUPTED;
        }
        process.exit(exitCode);
    });
}

function printEnd({ work, outcome }: GenerationEnd, spinner: Ora, print: Print): void {
    const error = work.generateStatus?.error;
    switch (outcome) {
        case 'generated':
            spinner.succeed('Generation process finished!');
            break;
        case 'failed':
            spinner.fail('Generation failed');
            if (error) print(chalk.red(`Error: ${error}`));
            break;
        case 'cancelled':
            spinner.warn('Generation cancelled');
            if (error) print(chalk.yellow(error));
            break;
        case 'timeout':
            spinner.warn('Status check timed out after 30 minutes');
            return;
        case 'idle':
            spinner.stop();
            print(chalk.yellow('\n⚠ No active generation detected.'));
    }
    printWorkSummary(work, print);
}

/** With `--wait` the exit code tells a script how the generation ended. */
export function requireSuccess({ work, outcome }: GenerationEnd): void {
    const details = { work: describeWork(work) };
    if (outcome === 'timeout') {
        const message = 'The generation was still running after 30 minutes.';
        throw new CommandRefusal('timeout', message, details);
    }
    if (outcome === 'failed') {
        const message = work.generateStatus?.error || 'The generation failed.';
        throw new CommandRefusal('operation_failed', message, details);
    }
    if (outcome === 'cancelled') {
        throw new CommandRefusal('operation_failed', 'The generation was cancelled.', details);
    }
}

async function showStatus(
    { work, json, print }: WorkContext,
    options: StatusOptions,
): Promise<object> {
    if (json && !options.wait) {
        const { work: current } = await getApiService().getWork(work.id);
        return describeWork(current);
    }

    const spinner = ora('Fetching Work status...').start();
    stopOnInterrupt(spinner, print, Boolean(options.wait));
    try {
        const end = await followGeneration(work.id, spinner);
        printEnd(end, spinner, print);
        if (options.wait) {
            requireSuccess(end);
        }
        return describeWork(end.work);
    } catch (error) {
        if (spinner.isSpinning) {
            spinner.fail('Failed to fetch Work status');
        }
        throw error;
    }
}

const command = addWorkArgument(
    new Command('status').description('Check the status of a Work'),
).option('--wait', 'Exit with code 1 when the generation failed; with --json, wait for its end');

export const statusCommand = addJsonOption(command).action(
    async (reference: string | undefined, options: StatusOptions) => {
        await runOnWork({ title: 'Work Status', reference, options, need: 'read' }, (context) =>
            showStatus(context, options),
        );
    },
);

function formatStatus(status?: string) {
    if (!status) {
        return 'not started';
    }
    return status.toLowerCase();
}

function printWorkSummary(work: Work, print: Print) {
    print('');
    print(chalk.gray('Name:'), chalk.white(work.name));
    print(chalk.gray('Generation status:'), chalk.white(formatStatus(work.generateStatus?.status)));

    if (work.generateStatus?.error) {
        print(chalk.red(`Generation error: ${work.generateStatus.error}`));
    }

    if (work.generateStatus?.step) {
        print(chalk.gray('Last step:'), chalk.white(getDynamicStepText(work.generateStatus)));
    }

    if (work.deployProvider) {
        print(chalk.gray('Deploy provider:'), chalk.white(work.deployProvider));
    }

    print(
        chalk.gray('Deployment status:'),
        chalk.white(work.deploymentState ? work.deploymentState.toLowerCase() : 'unknown'),
    );

    if (work.deploymentStartedAt) {
        print(
            chalk.gray('Last deployment:'),
            chalk.white(new Date(work.deploymentStartedAt).toLocaleString()),
        );
    }

    if (work.website) {
        print(chalk.gray('Website URL:'), chalk.white(work.website));
    }
}
