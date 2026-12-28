import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FindOptionsWhere, Repository } from 'typeorm';
import { ownershipRelationScopeOf, ownershipWhereWith } from '../database/ownership-scope';
import type { Agent } from '../entities/agent.entity';
import { Mission } from '../entities/mission.entity';
import { WorkProposal } from '../entities/work-proposal.entity';
import { Work } from '../entities/work.entity';
import { cutWhole, neutralizeUntrustedLine } from '../utils/untrusted-content';
import type { RunTask } from './run-task-works';

/**
 * All descriptions of one run together. The prompt keeps 800 tokens (3,200
 * characters) for the scope and cuts from the start, where the marks around
 * this text, the ids and the names are. So three long names, the descriptions,
 * their notes and the line of a chat with a long Task title stay below that.
 */
export const RUN_SCOPE_DESCRIPTION_MAX_CHARS = 2_000;
const NAME_MAX_CHARS = 120;

type ScopeAgent = Pick<
    Agent,
    'userId' | 'tenantId' | 'organizationId' | 'missionId' | 'ideaId' | 'workId'
>;

interface ScopeEntry {
    kind: 'Mission' | 'Idea' | 'Work';
    name: string;
    description: string;
}

interface ScopeRow {
    id: string;
    userId: string;
    description: string;
}

/**
 * Tells a run what its Mission, Idea or Work is about: the name and the
 * description people gave it. A Task that belongs to one decides, otherwise
 * the Agent's own scope does. An Agent of the whole workspace gets nothing.
 *
 * Only rows of the Agent's own person and Organization are read. A row that is
 * gone, belongs to someone else or can't be read is left out: it never stops a run.
 */
@Injectable()
export class RunScopeDescriptionService {
    private readonly logger = new Logger(RunScopeDescriptionService.name);

    constructor(
        @Optional()
        @InjectRepository(Mission)
        private readonly missions?: Repository<Mission>,
        @Optional()
        @InjectRepository(WorkProposal)
        private readonly ideas?: Repository<WorkProposal>,
        @Optional()
        @InjectRepository(Work)
        private readonly works?: Repository<Work>,
    ) {}

    async describe(agent: ScopeAgent, task?: RunTask | null): Promise<string | null> {
        const scope = task && hasScope(task) ? task : agent;
        const [mission, idea, work] = await Promise.all([
            this.readOwned(this.missions, scope.missionId, agent),
            this.readOwned(this.ideas, scope.ideaId, agent),
            this.readOwned(this.works, scope.workId, agent),
        ]);
        const entries: ScopeEntry[] = [];
        if (mission) {
            entries.push({
                kind: 'Mission',
                name: mission.title,
                description: mission.description,
            });
        }
        if (idea) {
            entries.push({ kind: 'Idea', name: idea.title, description: idea.description });
        }
        if (work) {
            entries.push({ kind: 'Work', name: work.name, description: work.description });
        }
        if (entries.length === 0) return null;
        const room = Math.floor(RUN_SCOPE_DESCRIPTION_MAX_CHARS / entries.length);
        return entries.map((entry) => renderEntry(entry, room)).join('\n\n');
    }

    private async readOwned<T extends ScopeRow>(
        rows: Repository<T> | undefined,
        id: string | null | undefined,
        agent: ScopeAgent,
    ): Promise<T | null> {
        if (!rows || !id) return null;
        try {
            return await rows.findOne({
                where: ownershipWhereWith<T>(agent.userId, ownershipRelationScopeOf(agent), {
                    id,
                } as FindOptionsWhere<T>),
            });
        } catch (error) {
            this.logger.warn(`What ${id} is about could not be read for a run: ${error}`);
            return null;
        }
    }
}

function hasScope(task: RunTask): boolean {
    return Boolean(task.missionId || task.ideaId || task.workId);
}

function renderEntry(entry: ScopeEntry, room: number): string {
    const name = neutralizeUntrustedLine(entry.name, { maxChars: NAME_MAX_CHARS });
    const description = (entry.description ?? '').trim();
    if (!description) return `${entry.kind} "${name}", without a description.`;
    return `${entry.kind} "${name}":\n${cutWithNote(description, room)}`;
}

function cutWithNote(text: string, room: number): string {
    if (text.length <= room) return text;
    const kept = cutWhole(text, room).trimEnd();
    return `${kept}\n[The description goes on: ${text.length - kept.length} more characters were left out.]`;
}
