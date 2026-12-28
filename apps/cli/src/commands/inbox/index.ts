import { Command } from 'commander';
import { listCommand } from './list';
import { replyCommand } from './reply';
import { showCommand } from './show';

export const inboxCommand = new Command('inbox')
    .description('Inbox: list, show, reply')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(replyCommand);
