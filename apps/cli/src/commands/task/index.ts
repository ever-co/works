import { Command } from 'commander';
import { commentCommand } from './comment';
import { createCommand } from './create';
import { diffCommand } from './diff';
import { listCommand } from './list';
import { moveCommand } from './move';
import { openCommand } from './open';
import { runCommand } from './run';
import { showCommand } from './show';

export const taskCommand = new Command('task')
    .description('Tasks: list, show, create, comment, run, move, diff, open')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(createCommand)
    .addCommand(commentCommand)
    .addCommand(runCommand)
    .addCommand(moveCommand)
    .addCommand(diffCommand)
    .addCommand(openCommand);
