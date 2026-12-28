import { Command } from 'commander';
import chalk from 'chalk';
import type { AgentRun } from '../../services/agent-runs';
import { oneLine } from '../../utils/plain-text';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { fleetTable } from '../fleet/fleet-output';
import { resolveAgentId } from './agents';
import { formatDuration } from './run-output';

interface RunsOptions extends ScriptOptions {
    limit: string;
    offset?: string;
}

interface RunPage {
    data: AgentRun[];
    meta: { total: number; limit: number; offset: number };
}

async function loadRuns(reference: string, options: RunsOptions): Promise<RunPage> {
    const agentId = await resolveAgentId(reference);
    return fleetRequest<RunPage>({
        method: 'GET',
        path: `/agents/${agentId}/runs`,
        query: { limit: options.limit, offset: options.offset },
    });
}

function describeDuration({ durationMs }: AgentRun): string {
    if (durationMs === null) {
        return '-';
    }
    return formatDuration(durationMs);
}

function printRuns({ data, meta }: RunPage): void {
    if (data.length === 0) {
        console.log(chalk.yellow('This Agent has no runs.'));
        return;
    }
    const rows = data.map((run) => [
        run.id,
        run.status,
        new Date(run.startedAt ?? run.createdAt).toLocaleString(),
        describeDuration(run),
        oneLine(run.errorMessage ?? run.summary ?? '', 80),
    ]);
    console.log(fleetTable([['RUN', 'STATUS', 'STARTED', 'TOOK', 'RESULT'], ...rows]));
    if (meta.total > data.length) {
        const count = `${data.length} of ${meta.total} runs`;
        console.log(chalk.gray(`\n${count}. See more with --limit and --offset.`));
    }
}

const command = new Command('runs')
    .description('List the runs of an Agent, the newest first')
    .argument('<agent>', 'Its name or id')
    .option('--limit <n>', 'How many, at most 200', '20')
    .option('--offset <n>', 'How many to skip');

export const runsCommand = addJsonOption(command).action(
    async (reference: string, options: RunsOptions) => {
        await runPlatformCommand(options, () => loadRuns(reference, options), printRuns);
    },
);
