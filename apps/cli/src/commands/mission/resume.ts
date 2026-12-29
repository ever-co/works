import { Command } from 'commander';
import chalk from 'chalk';
import { plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { changeMission } from './missions';

const command = new Command('resume')
    .description('Let a paused Mission go on')
    .argument('<mission>', 'Its id');

export const resumeCommand = addJsonOption(command).action(
    async (id: string, options: ScriptOptions) => {
        await runPlatformCommand(
            options,
            () => changeMission(id, 'resume'),
            ({ title }) => console.log(chalk.green(`✓ "${plainText(title)}" goes on.`)),
        );
    },
);
