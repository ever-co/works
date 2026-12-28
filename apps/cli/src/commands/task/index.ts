import { Command } from 'commander';
import { createCommand } from './create';
import { listCommand } from './list';
import { openCommand } from './open';
import { showCommand } from './show';

export const taskCommand = new Command('task')
    .description('Tasks: list, show, create, open')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(createCommand)
    .addCommand(openCommand);
