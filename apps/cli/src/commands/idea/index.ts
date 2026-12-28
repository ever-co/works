import { Command } from 'commander';
import { addCommand } from './add';
import { dismissCommand } from './dismiss';
import { listCommand } from './list';
import { showCommand } from './show';

export const ideaCommand = new Command('idea')
    .description('Ideas: list, add, show, dismiss')
    .addCommand(listCommand)
    .addCommand(addCommand)
    .addCommand(showCommand)
    .addCommand(dismissCommand);
