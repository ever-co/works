import { Command } from 'commander';
import { listCommand } from './list';
import { useCommand } from './use';

export const orgCommand = new Command('org')
    .description('Choose the organization you work in (list, use)')
    .addCommand(listCommand)
    .addCommand(useCommand);
