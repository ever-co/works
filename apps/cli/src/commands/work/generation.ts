import chalk from 'chalk';
import ora, { type Ora } from 'ora';
import {
    GenerateStatusType,
    getDynamicStepProgress,
    getDynamicStepText,
    getItemsProcessedText,
    type Work,
} from '@ever-works/cli-shared';
import { getApiService } from '../../services/api.service';
import { CommandRefusal, type Print } from '../../utils/script-command';
import { wait } from '../../utils/wait';
import { describeWork } from './works';

const POLL_INTERVAL = 5000;
const MAX_WAIT = 30 * 60 * 1000;

type GenerationOutcome = 'generated' | 'failed' | 'cancelled' | 'idle' | 'timeout';

export interface GenerationEnd {
    work: Work;
    outcome: GenerationOutcome;
}

/** How a generation ended, `idle` when none was ever started, null while one is running. */
function outcomeOf(work: Work): GenerationOutcome | null {
    switch (work.generateStatus?.status) {
        case GenerateStatusType.GENERATING:
            return null;
        case GenerateStatusType.GENERATED:
            return 'generated';
        case GenerateStatusType.ERROR:
            return 'failed';
        case GenerateStatusType.CANCELLED:
            return 'cancelled';
        default:
            return 'idle';
    }
}

function progressText(work: Work, startedAt: number): string {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const time = `[${Math.floor(elapsed / 60)}m ${elapsed % 60}s]`;
    const status = work.generateStatus;
    const hasStep = Boolean(status?.step || status?.stepName);
    if (!status || !hasStep) {
        return `Generating ${time}...`;
    }

    const items = getItemsProcessedText(status);
    let itemsSuffix = '';
    if (items) {
        itemsSuffix = ` (${items})`;
    }
    const step = `${getDynamicStepText(status)}${itemsSuffix}`;
    return `Generating ${time}: ${step} - ${getDynamicStepProgress(status)}%`;
}

/** Waits until no generation is running, at most 30 minutes. */
async function followGeneration(workId: string, spinner: Ora): Promise<GenerationEnd> {
    const startedAt = Date.now();
    while (true) {
        const { work } = await getApiService().getWork(workId);
        const outcome = outcomeOf(work);
        if (outcome) {
            return { work, outcome };
        }
        if (Date.now() - startedAt > MAX_WAIT) {
            return { work, outcome: 'timeout' };
        }
        spinner.text = progressText(work, startedAt);
        await wait(POLL_INTERVAL);
    }
}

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

/** Ctrl+C ends the watching, never the generation. */
function stopOnInterrupt(spinner: Ora, print: Print): void {
    process.on('SIGINT', () => {
        spinner.stop();
        print(chalk.yellow('\n\n⚠ Status check cancelled by user.'));
        process.exit(0);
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

/** Shows the progress of a generation until it ends, then how it ended. */
export async function watchGeneration(workId: string, print: Print): Promise<GenerationEnd> {
    const spinner = ora('Fetching Work status...').start();
    stopOnInterrupt(spinner, print);
    try {
        const end = await followGeneration(workId, spinner);
        printEnd(end, spinner, print);
        return end;
    } catch (error) {
        if (spinner.isSpinning) {
            spinner.fail('Failed to fetch Work status');
        }
        throw error;
    }
}
