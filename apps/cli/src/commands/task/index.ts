import { Command } from 'commander';
import { commentCommand } from './comment';
import { createCommand } from './create';
import { diffCommand } from './diff';
import { listCommand } from './list';
import { moveCommand } from './move';
import { openCommand } from './open';
import { showCommand } from './show';

export const taskCommand = new Command('task')
    .description('Tasks: list, show, create, comment, move, diff, open')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(createCommand)
    .addCommand(commentCommand)
    .addCommand(moveCommand)
    .addCommand(diffCommand)
    .addCommand(openCommand);
