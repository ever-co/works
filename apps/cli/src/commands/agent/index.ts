import { Command } from 'commander';
import { budgetCommand } from './budget';
import { followCommand } from './follow';
import { listCommand } from './list';
import { runCommand } from './run';
import { runsCommand } from './runs';
import { showCommand } from './show';
import { steerCommand } from './steer';
import { stopCommand } from './stop';

export const agentCommand = new Command('agent')
    .description('Agents: list, show, runs, run, follow, stop, steer, budget')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(runsCommand)
    .addCommand(runCommand)
    .addCommand(followCommand)
    .addCommand(stopCommand)
    .addCommand(steerCommand)
    .addCommand(budgetCommand);
