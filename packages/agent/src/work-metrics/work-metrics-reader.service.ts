import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { In, Not, Repository } from 'typeorm';
import type { WorkMetricsSourceMetricId } from '@ever-works/contracts';
import type { MetricDescriptor, MetricSample } from '@ever-works/plugin';
import { AgentMembership } from '../entities/agent-membership.entity';
import { Agent, AgentStatus } from '../entities/agent.entity';
import { Task, TaskStatus } from '../entities/task.entity';
import type { Work } from '../entities/work.entity';
import { WorkOwnershipService } from '../services/work-ownership.service';

/** The numbers the platform counts from its own tables. */
export type PlatformWorkMetricId = Exclude<WorkMetricsSourceMetricId, 'conversions'>;

/**
 * What the built-in source offers. A count is the number as it is now whatever the window, so those
 * three take every window; `conversions` takes the ones analytics plugins count over.
 */
const WORK_METRIC_DESCRIPTORS: readonly MetricDescriptor[] = [
    {
        id: 'agents',
        label: 'Agents of the Work',
        unit: 'count',
        supportedWindows: ['day', 'week', 'month', 'total', 'point'],
    },
    {
        id: 'open-tasks',
        label: 'Open Tasks of the Work',
        unit: 'count',
        supportedWindows: ['day', 'week', 'month', 'total', 'point'],
    },
    {
        id: 'days-active',
        label: 'Days since the Work was created',
        unit: 'days',
        supportedWindows: ['day', 'week', 'month', 'total', 'point'],
    },
    {
        id: 'conversions',
        label: 'Conversions of the Work',
        unit: 'count',
        supportedWindows: ['day', 'week', 'month'],
    },
];

const CLOSED_TASK_STATUSES = [TaskStatus.DONE, TaskStatus.CANCELLED];
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

function wholeDaysSince(start: Date, now: Date): number {
    const elapsed = now.getTime() - start.getTime();
    return Math.max(0, Math.floor(elapsed / MILLISECONDS_PER_DAY));
}

/**
 * The platform's own numbers about one Work, for the built-in `work-metrics` source of
 * `MetricsFacadeService`. Read-only.
 *
 * A Goal reads as its owner, so every read starts with {@link findVisibleWork}: a Goal that names
 * somebody else's Work, or a Work its owner has left, learns nothing about it.
 */
@Injectable()
export class WorkMetricsReaderService {
    constructor(
        private readonly ownership: WorkOwnershipService,
        @InjectRepository(Agent)
        private readonly agents: Repository<Agent>,
        @InjectRepository(Task)
        private readonly tasks: Repository<Task>,
    ) {}

    listMetrics(): MetricDescriptor[] {
        return [...WORK_METRIC_DESCRIPTORS];
    }

    /** The Work when `userId` may view it, else `null`: missing and forbidden answer the same. */
    async findVisibleWork(workId: string, userId: string): Promise<Work | null> {
        if (!isUUID(workId)) return null;
        try {
            const access = await this.ownership.ensureCanView(workId, userId);
            return access.work;
        } catch (error) {
            const isRefusal =
                error instanceof NotFoundException || error instanceof ForbiddenException;
            if (isRefusal) return null;
            throw error;
        }
    }

    /** One number as it is now. The caller has checked the Work with {@link findVisibleWork}. */
    async read(
        metricId: PlatformWorkMetricId,
        work: Pick<Work, 'id' | 'createdAt'>,
    ): Promise<MetricSample> {
        const now = new Date();
        const at = now.toISOString();
        switch (metricId) {
            case 'agents':
                return { value: await this.countAgents(work.id), unit: 'count', at };
            case 'open-tasks':
                return { value: await this.countOpenTasks(work.id), unit: 'count', at };
            case 'days-active':
                return { value: wholeDaysSince(work.createdAt, now), unit: 'days', at };
        }
    }

    /** The Agents the Work's header lists: the ones made for the Work and the ones lent to it. */
    private countAgents(workId: string): Promise<number> {
        const query = this.agents.createQueryBuilder('agent');
        const lentToWork = query
            .subQuery()
            .select('1')
            .from(AgentMembership, 'membership')
            .where('membership.agentId = agent.id')
            .andWhere('membership.targetType = :targetType')
            .andWhere('membership.targetId = :workId')
            .getQuery();
        return query
            .where('agent.status != :archived')
            .andWhere(`(agent.workId = :workId OR EXISTS ${lentToWork})`)
            .setParameters({ archived: AgentStatus.ARCHIVED, targetType: 'work', workId })
            .getCount();
    }

    /** The Tasks the Work's board shows and nobody has closed yet. */
    private countOpenTasks(workId: string): Promise<number> {
        return this.tasks.count({
            where: { workId, hiddenFromBoard: false, status: Not(In(CLOSED_TASK_STATUSES)) },
        });
    }
}
