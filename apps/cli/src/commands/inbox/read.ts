import { Command } from 'commander';
import chalk from 'chalk';
import type { InboxItemDto } from '@ever-works/contracts';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { changeMessage } from './messages';

interface ReadOptions extends ScriptOptions {
    undo?: boolean;
}

function markMessage(id: string, options: ReadOptions): Promise<InboxItemDto> {
    return changeMessage<InboxItemDto>(id, 'PATCH', 'read', { unread: Boolean(options.undo) });
}

function printMarked(message: InboxItemDto): void {
    if (message.unread) {
        console.log(chalk.green('✓ The message is unread again.'));
        return;
    }
    console.log(chalk.green('✓ The message is marked as read.'));
}

const command = new Command('read')
    .description('Mark a message as read')
    .argument('<message>', 'Its id')
    .option('--undo', 'Mark it as unread again');

export const readCommand = addJsonOption(command).action(
    async (id: string, options: ReadOptions) => {
        await runPlatformCommand(options, () => markMessage(id, options), printMarked);
    },
);
