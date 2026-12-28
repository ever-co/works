import { Command } from 'commander';
import chalk from 'chalk';
import { readCount, readOffset } from '../../utils/count-option';
import { oneLine } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { readView } from '../../utils/view-option';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import type { Mission } from './missions';

/** The platform gives one row more than a page, so a list knows whether there are more. */
const MAX_LIMIT = 100;

interface ListOptions extends ScriptOptions {
    status?: string;
    search?: string;
    view?: string;
    limit: string;
    offset?: string;
}

interface MissionList {
    missions: Mission[];
    hasMore: boolean;
}

async function listMissions(options: ListOptions): Promise<MissionList> {
    const limit = readCount(options.limit, '--limit', MAX_LIMIT);
    const rows = await fleetRequest<Mission[]>({
        method: 'GET',
        path: '/me/missions',
        query: {
            status: options.status,
            search: options.search,
            view: readView(options.view),
            limit: limit + 1,
            offset: readOffset(options.offset),
        },
    });
    return { missions: rows.slice(0, limit), hasMore: rows.length > limit };
}

function printMissions({ missions, hasMore }: MissionList): void {
    if (missions.length === 0) {
        console.log(chalk.yellow('No Missions found.'));
        return;
    }
    const rows = missions.map((mission) => [
        mission.status,
        oneLine(mission.title, 60),
        mission.schedule ?? 'once',
        mission.id,
    ]);
    console.log(fleetTable([['STATUS', 'TITLE', 'RUNS', 'ID'], ...rows]));
    if (hasMore) {
        console.log(chalk.gray('\nThere are more. See them with --limit and --offset.'));
    }
}

const command = new Command('list')
    .description('List your Missions')
    .option('--status <status>', 'Only active, paused, completed or failed')
    .option('--search <text>', 'Only with this text')
    .option('--view <view>', 'mine (default), shared with you, or all of the organization')
    .option('--limit <n>', 'How many, at most 100', '50')
    .option('--offset <n>', 'How many to skip');

export const listCommand = addJsonOption(command).action(async (options: ListOptions) => {
    await runPlatformCommand(options, () => listMissions(options), printMissions);
});
