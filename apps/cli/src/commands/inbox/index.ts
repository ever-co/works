import { Command } from 'commander';
import { archiveCommand } from './archive';
import { listCommand } from './list';
import { readCommand } from './read';
import { replyCommand } from './reply';
import { showCommand } from './show';

export const inboxCommand = new Command('inbox')
    .description('Inbox: list, show, reply, read, archive')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(replyCommand)
    .addCommand(readCommand)
    .addCommand(archiveCommand);
