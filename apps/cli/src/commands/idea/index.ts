import { Command } from 'commander';
import { addCommand } from './add';
import { buildCommand } from './build';
import { dismissCommand } from './dismiss';
import { listCommand } from './list';
import { showCommand } from './show';

export const ideaCommand = new Command('idea')
    .description('Ideas: list, add, show, build, dismiss')
    .addCommand(listCommand)
    .addCommand(addCommand)
    .addCommand(showCommand)
    .addCommand(buildCommand)
    .addCommand(dismissCommand);
