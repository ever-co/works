import { Command } from 'commander';
import chalk from 'chalk';
import { oneLine, plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import {
    addScriptOptions,
    CommandRefusal,
    confirmAction,
    requireSomeoneToConfirm,
    type ScriptOptions,
} from '../../utils/script-command';
import { changeMission, loadMission, type Mission } from './missions';

const OUTCOMES = ['succeeded', 'partially_succeeded', 'failed', 'cancelled', 'superseded'];

interface CompleteOptions extends ScriptOptions {
    outcome?: string;
}

/** `Partially-Succeeded` is as good as `partially_succeeded`. */
function readOutcome(outcome: string | undefined): string | undefined {
    const value = outcome?.trim().toLowerCase().replaceAll('-', '_');
    if (value !== undefined && !OUTCOMES.includes(value)) {
        throw new CommandRefusal('invalid', `--outcome must be one of ${OUTCOMES.join(', ')}.`, {
            option: '--outcome',
        });
    }
    return value;
}

async function completeMission(id: string, options: CompleteOptions): Promise<Mission | null> {
    const outcome = readOutcome(options.outcome);
    requireSomeoneToConfirm(options);
    const { title } = await loadMission(id);
    const message = `Complete "${oneLine(title)}"? It cannot run again afterwards.`;
    const isWanted = await confirmAction({ message, default: false }, options);
    if (!isWanted) {
        return null;
    }
    return changeMission(id, 'complete', { outcome });
}

function printCompleted(mission: Mission | null): void {
    if (!mission) {
        console.log(chalk.yellow('Nothing changed.'));
        return;
    }
    console.log(chalk.green(`✓ "${plainText(mission.title)}" is complete.`));
}

const command = new Command('complete')
    .description('Close a Mission for good')
    .argument('<mission>', 'Its id')
    .option('--outcome <outcome>', `How it went: ${OUTCOMES.join(', ')}`);

export const completeCommand = addScriptOptions(command).action(
    async (id: string, options: CompleteOptions) => {
        await runPlatformCommand(options, () => completeMission(id, options), printCompleted);
    },
);
