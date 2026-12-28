import { CommandRefusal } from '../../utils/script-command';
import { fleetRequest } from '../fleet/fleet-client';
import { FLEET_CLI_UUID } from '../fleet/fleet-output';

/** What the commands read of an Agent. */
export interface Agent {
    id: string;
    name: string;
    slug: string;
    status: string;
    title: string | null;
    /** What the owner wrote when pausing it. */
    haltNote?: string | null;
    /** How often it starts on its own, or null when it does not. */
    heartbeatCadence?: string | null;
    nextHeartbeatAt?: string | null;
    /** How its last run ended, only in a list. */
    latestRun?: { status: string; finishedAt: string } | null;
}

export interface AgentPage {
    data: Agent[];
    meta: { total: number; limit: number; offset: number };
}

const PAGE_SIZE = 200;

export async function loadAllAgents(): Promise<Agent[]> {
    const agents: Agent[] = [];
    while (true) {
        const page = await fleetRequest<AgentPage>({
            method: 'GET',
            path: '/agents',
            query: { limit: PAGE_SIZE, offset: agents.length },
        });
        agents.push(...page.data);
        const isLastPage = page.data.length === 0 || agents.length >= page.meta.total;
        if (isLastPage) {
            return agents;
        }
    }
}

export async function loadAgent(id: string): Promise<Agent> {
    return fleetRequest<Agent>({ method: 'GET', path: `/agents/${id}` });
}

/** The Agent a person names on the command line, by its id or by its name in any case. */
export async function findAgent(reference: string): Promise<Agent> {
    const name = reference.trim().toLowerCase();
    if (FLEET_CLI_UUID.test(name)) {
        return loadAgent(name);
    }
    const agents = await loadAllAgents();
    const matches = agents.filter(
        (agent) => agent.name.toLowerCase() === name || agent.slug.toLowerCase() === name,
    );
    if (matches.length === 0) {
        throw new CommandRefusal('not_found', `You have no Agent named "${reference}" here.`);
    }
    if (matches.length > 1) {
        const ids = matches.map((agent) => agent.id);
        throw new CommandRefusal(
            'invalid',
            `${matches.length} Agents are named "${reference}". Use the id instead: ${ids.join(', ')}.`,
            { ids },
        );
    }
    return matches[0];
}

/** The name as it is typed after a command, in quotes when it has a space. */
export function quoteReference(reference: string): string {
    if (/^[\w.-]+$/.test(reference)) {
        return reference;
    }
    return `"${reference}"`;
}

/** The id alone, for the commands that send nothing else. An id costs no request. */
export async function resolveAgentId(reference: string): Promise<string> {
    if (FLEET_CLI_UUID.test(reference)) {
        return reference;
    }
    const agent = await findAgent(reference);
    return agent.id;
}
