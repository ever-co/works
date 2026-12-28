import { Command } from 'commander';
import { budgetCommand } from './budget';
import { followCommand } from './follow';
import { listCommand } from './list';
import { pauseCommand } from './pause';
import { resumeCommand } from './resume';
import { runCommand } from './run';
import { runsCommand } from './runs';
import { showCommand } from './show';
import { steerCommand } from './steer';
import { stopCommand } from './stop';

export const agentCommand = new Command('agent')
    .description('Agents: list, show, runs, run, follow, stop, steer, pause, resume, budget')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(runsCommand)
    .addCommand(runCommand)
    .addCommand(followCommand)
    .addCommand(stopCommand)
    .addCommand(steerCommand)
    .addCommand(pauseCommand)
    .addCommand(resumeCommand)
    .addCommand(budgetCommand);
