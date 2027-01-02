import { Command } from 'commander';
import chalk from 'chalk';
import { webAddress } from '../../services/web-address';
import { plainText } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { readText } from '../../utils/text-option';
import { fleetRequest } from '../fleet/fleet-client';
import type { Mission } from './missions';

interface CreateOptions extends ScriptOptions {
    title?: string;
    description?: string;
    file?: string;
    schedule?: string;
    autoBuild?: boolean;
}

interface CreatedMission extends Mission {
    url: string;
}

function readType(schedule: string | undefined): Mission['type'] {
    if (schedule) {
        return 'scheduled';
    }
    return 'one-shot';
}

async function createMission(options: CreateOptions): Promise<CreatedMission> {
    const description = readText(options.description, options.file, '--description');
    if (!description?.trim()) {
        throw new CommandRefusal(
            'invalid',
            'Say what the Mission is about with --description or --file.',
            { option: '--description' },
        );
    }
    const mission = await fleetRequest<Mission>({
        method: 'POST',
        path: '/me/missions',
        body: {
            title: options.title,
            description,
            type: readType(options.schedule),
            schedule: options.schedule,
            autoBuildWorks: options.autoBuild,
        },
    });
    return { ...mission, url: await webAddress(`/missions/${mission.id}`) };
}

function printCreated(mission: CreatedMission): void {
    console.log(chalk.green(`✓ The Mission "${plainText(mission.title)}" is created.`));
    for (const warning of mission.warnings ?? []) {
        console.log(chalk.yellow(plainText(warning)));
    }
    console.log(mission.url);
    console.log(chalk.gray(`Run it now with: works mission run ${mission.id}`));
}

const command = new Command('create')
    .description('Create a Mission')
    .option('--description <text>', 'What it is about and what should come of it')
    .option('--file <path>', 'Take the description from a file')
    .option('--title <title>', 'Its title (default: made from the description)')
    .option('--schedule <cron>', 'When it runs by itself, like "0 9 * * 1" (default: only once)')
    .option('--auto-build', 'Build the Ideas it finds without asking you');

export const createCommand = addJsonOption(command).action(async (options: CreateOptions) => {
    await runPlatformCommand(options, () => createMission(options), printCreated);
});
