import type { AgentRun } from '../../services/agent-runs';
import { CommandRefusal } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';
import { quoteReference } from './agents';

async function loadRunsWith(agentId: string, status: AgentRun['status']): Promise<AgentRun[]> {
    const { data } = await fleetRequest<{ data: AgentRun[] }>({
        method: 'GET',
        path: '/agents/runs',
        query: { agentId, status },
    });
    return data;
}

/** The runs of an Agent that have not ended: the ones at work first, then the waiting ones. */
export async function loadOpenRuns(agentId: string): Promise<AgentRun[]> {
    const [running, queued] = await Promise.all([
        loadRunsWith(agentId, 'running'),
        loadRunsWith(agentId, 'queued'),
    ]);
    return [...running, ...queued];
}

/** The run a person names, or the only one that goes on when they name none. */
export async function chooseRunId(
    agentId: string,
    reference: string,
    runId: string | undefined,
): Promise<string> {
    if (runId !== undefined) {
        if (!FLEET_CLI_UUID.test(runId)) {
            throw new CommandRefusal(
                'invalid',
                `"${runId}" is not the id of a run. "works agent runs ${quoteReference(reference)}" lists them.`,
                { option: '<run>' },
            );
        }
        return runId;
    }
    const runs = await loadOpenRuns(agentId);
    if (runs.length === 0) {
        throw new CommandRefusal(
            'not_found',
            `${reference} has no run that goes on. "works agent runs ${quoteReference(reference)}" lists the last ones.`,
        );
    }
    if (runs.length > 1) {
        const ids = runs.map((run) => run.id);
        throw new CommandRefusal(
            'invalid',
            `${reference} has ${runs.length} runs that go on. Name one: ${ids.join(', ')}.`,
            { ids },
        );
    }
    return runs[0].id;
}
