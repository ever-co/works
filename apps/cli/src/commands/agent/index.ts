import { Command } from 'commander';
import { budgetCommand } from './budget';
import { listCommand } from './list';
import { runsCommand } from './runs';
import { showCommand } from './show';

export const agentCommand = new Command('agent')
    .description('Agents: list, show, runs, budget')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(runsCommand)
    .addCommand(budgetCommand);
