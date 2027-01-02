import { Command } from 'commander';
import chalk from 'chalk';
import type { InboxItemDto } from '@ever-works/contracts';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { changeMessage } from './messages';

interface ArchiveOptions extends ScriptOptions {
    undo?: boolean;
}

function moveMessage(id: string, options: ArchiveOptions): Promise<InboxItemDto> {
    let action = 'archive';
    if (options.undo) {
        action = 'unarchive';
    }
    return changeMessage<InboxItemDto>(id, 'POST', action);
}

function printMoved(message: InboxItemDto): void {
    if (message.status === 'archived') {
        console.log(chalk.green('✓ The message is archived.'));
        console.log(chalk.gray(`Get it back with: works inbox archive ${message.id} --undo`));
        return;
    }
    console.log(chalk.green('✓ The message is back in the Inbox.'));
}

const command = new Command('archive')
    .description('Put a message away')
    .argument('<message>', 'Its id')
    .option('--undo', 'Put it back in the Inbox');

export const archiveCommand = addJsonOption(command).action(
    async (id: string, options: ArchiveOptions) => {
        await runPlatformCommand(options, () => moveMessage(id, options), printMoved);
    },
);
