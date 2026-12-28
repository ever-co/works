import { Command } from 'commander';
import { listCommand } from './list';
import { showCommand } from './show';

export const inboxCommand = new Command('inbox')
    .description('Inbox: list, show')
    .addCommand(listCommand)
    .addCommand(showCommand);
