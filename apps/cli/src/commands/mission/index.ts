import { Command } from 'commander';
import { completeCommand } from './complete';
import { createCommand } from './create';
import { listCommand } from './list';
import { pauseCommand } from './pause';
import { resumeCommand } from './resume';
import { runCommand } from './run';
import { showCommand } from './show';

export const missionCommand = new Command('mission')
    .description('Missions: list, show, create, run, pause, resume, complete')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(createCommand)
    .addCommand(runCommand)
    .addCommand(pauseCommand)
    .addCommand(resumeCommand)
    .addCommand(completeCommand);
