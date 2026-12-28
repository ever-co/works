import { Injectable, Logger } from '@nestjs/common';
import type { RailRefusalAgent, RailRefusalDto, RailRefusalListDto } from '@ever-works/contracts';
import { AgentRepository } from '@ever-works/agent/database';
import { RecordAccessPolicy } from '@ever-works/agent/record-visibility';

/** Who reads the log, and in which workspace. */
export interface RefusalReader {
    userId: string;
    tenantId: string | null;
    organizationId: string | null;
}

interface KnownAgent {
    name: string;
    canOpen: boolean;
}

/**
 * Puts the name of its Agent on each line of the refusal log. The log keeps the id only, and the
 * screen can't ask for every Agent of a workspace. When the names can't be read, the lines go out
 * without them: a log of what was stopped must not fail over a name.
 */
@Injectable()
export class RefusalAgentsService {
    private readonly logger = new Logger(RefusalAgentsService.name);

    constructor(
        private readonly agents: AgentRepository,
        private readonly access: RecordAccessPolicy,
    ) {}

    async nameInLog(log: RailRefusalListDto, reader: RefusalReader): Promise<RailRefusalListDto> {
        const known = await this.readAgents([...log.items, ...log.groups], reader);
        if (known === null) return log;
        return {
            ...log,
            items: log.items.map((item) => withAgent(item, known)),
            groups: log.groups.map((group) => withAgent(group, known)),
        };
    }

    async nameInStops(stops: RailRefusalDto[], reader: RefusalReader): Promise<RailRefusalDto[]> {
        const known = await this.readAgents(stops, reader);
        if (known === null) return stops;
        return stops.map((stop) => withAgent(stop, known));
    }

    private async readAgents(
        lines: readonly RailRefusalAgent[],
        reader: RefusalReader,
    ): Promise<Map<string, KnownAgent> | null> {
        const ids = lines.flatMap((line) => line.agentId ?? []);
        try {
            const agents = await this.agents.findNamesByIds(ids);
            const known = new Map<string, KnownAgent>();
            for (const agent of agents) {
                const isOwn = agent.userId === reader.userId;
                const canOpen = isOwn || (await this.canOpenForeign(agent.id, reader));
                known.set(agent.id, { name: agent.name, canOpen });
            }
            return known;
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(
                `The names of the Agents in the refusal log could not be read: ${reason}`,
            );
            return null;
        }
    }

    private async canOpenForeign(id: string, reader: RefusalReader): Promise<boolean> {
        const { userId, tenantId, organizationId } = reader;
        const agent = await this.access.findVisibleNotOwned({
            aggregate: 'agent',
            userId,
            id,
            scope: { tenantId, organizationId },
        });
        return agent !== null;
    }
}

function withAgent<T extends RailRefusalAgent>(line: T, known: Map<string, KnownAgent>): T {
    if (line.agentId === null) return line;
    const agent = known.get(line.agentId);
    if (!agent) return { ...line, agentName: null, canOpenAgent: false };
    return { ...line, agentName: agent.name, canOpenAgent: agent.canOpen };
}
