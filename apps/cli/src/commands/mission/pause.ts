import { Command } from 'commander';
import chalk from 'chalk';
import { plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { changeMission } from './missions';

const command = new Command('pause')
    .description('Pause a Mission: its schedule stops until you resume it')
    .argument('<mission>', 'Its id');

export const pauseCommand = addJsonOption(command).action(
    async (id: string, options: ScriptOptions) => {
        await runPlatformCommand(
            options,
            () => changeMission(id, 'pause'),
            ({ title }) => console.log(chalk.green(`✓ "${plainText(title)}" is paused.`)),
        );
    },
);
