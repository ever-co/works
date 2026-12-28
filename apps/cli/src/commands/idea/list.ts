import { Command } from 'commander';
import chalk from 'chalk';
import { readCount, readOffset } from '../../utils/count-option';
import { oneLine } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { readView } from '../../utils/view-option';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import { IDEA_STATUSES, type Idea } from './ideas';

/** The platform gives one row more than a page, so a list knows whether there are more. */
const MAX_LIMIT = 100;
/** What still waits for somebody or something. */
const OPEN_STATUSES = 'pending,queued,building,failed';

interface ListOptions extends ScriptOptions {
    status: string;
    mission?: string;
    search?: string;
    view?: string;
    limit: string;
    offset?: string;
}

interface IdeaList {
    ideas: Idea[];
    hasMore: boolean;
}

function readStatuses(list: string): string[] {
    const statuses = list.split(',').map((status) => status.trim().toLowerCase());
    const wrong = statuses.find((status) => !IDEA_STATUSES.includes(status));
    if (wrong !== undefined) {
        throw new CommandRefusal(
            'invalid',
            `--status does not know "${wrong}". Use ${IDEA_STATUSES.join(', ')}.`,
            { option: '--status' },
        );
    }
    return statuses;
}

async function listIdeas(options: ListOptions): Promise<IdeaList> {
    const limit = readCount(options.limit, '--limit', MAX_LIMIT);
    const statuses = new URLSearchParams(
        readStatuses(options.status).map((status) => ['statuses', status]),
    );
    const rows = await fleetRequest<Idea[]>({
        method: 'GET',
        path: `/me/work-proposals?${statuses}`,
        query: {
            missionId: options.mission,
            search: options.search,
            view: readView(options.view),
            limit: limit + 1,
            offset: readOffset(options.offset),
        },
    });
    return { ideas: rows.slice(0, limit), hasMore: rows.length > limit };
}

function printIdeas({ ideas, hasMore }: IdeaList): void {
    if (ideas.length === 0) {
        console.log(chalk.yellow('No Ideas found.'));
        return;
    }
    const rows = ideas.map((idea) => [
        idea.status,
        oneLine(idea.title, 70),
        idea.suggestedKind ?? '-',
        idea.id,
    ]);
    console.log(fleetTable([['STATUS', 'TITLE', 'KIND', 'ID'], ...rows]));
    if (hasMore) {
        console.log(chalk.gray('\nThere are more. See them with --limit and --offset.'));
    }
}

const command = new Command('list')
    .description('List your Ideas that are not built yet')
    .option(
        '--status <list>',
        `Which ones, with commas: ${IDEA_STATUSES.join(', ')}`,
        OPEN_STATUSES,
    )
    .option('--mission <id>', 'Only the ones a Mission found')
    .option('--search <text>', 'Only with this text')
    .option('--view <view>', 'mine (default), shared with you, or all of the organization')
    .option('--limit <n>', 'How many, at most 100', '50')
    .option('--offset <n>', 'How many to skip');

export const listCommand = addJsonOption(command).action(async (options: ListOptions) => {
    await runPlatformCommand(options, () => listIdeas(options), printIdeas);
});
