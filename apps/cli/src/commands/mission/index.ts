import { Command } from 'commander';
import { createCommand } from './create';
import { listCommand } from './list';
import { showCommand } from './show';

export const missionCommand = new Command('mission')
    .description('Missions: list, show, create')
    .addCommand(listCommand)
    .addCommand(showCommand)
    .addCommand(createCommand);
