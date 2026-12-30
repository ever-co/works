import { Command } from 'commander';
import chalk from 'chalk';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { requireIdeaId } from './ideas';

interface DismissedIdea {
    id: string;
    status: 'dismissed';
}

async function dismissIdea(id: string): Promise<DismissedIdea> {
    requireIdeaId(id);
    await fleetRequest<void>({ method: 'PATCH', path: `/me/work-proposals/${id}/dismiss` });
    return { id, status: 'dismissed' };
}

const command = new Command('dismiss')
    .description('Take an Idea off your list')
    .argument('<idea>', 'Its id');

export const dismissCommand = addJsonOption(command).action(
    async (id: string, options: ScriptOptions) => {
        await runPlatformCommand(
            options,
            () => dismissIdea(id),
            () => console.log(chalk.green('✓ The Idea is dismissed.')),
        );
    },
);
