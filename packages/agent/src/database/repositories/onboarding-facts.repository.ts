import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentActionProposal } from '../../entities/agent-action-proposal.entity';
import { AgentEscalation } from '../../entities/agent-escalation.entity';
import { AgentRun } from '../../entities/agent-run.entity';
import { InboxItem } from '../../entities/inbox-item.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { ownershipSqlPredicate, ownershipWhereWith, type OwnershipScope } from '../ownership-scope';

/** The object that satisfied a first-hour milestone, and which kind it is. */
export interface OnboardingFact {
    readonly kind: 'task' | 'run' | 'approval' | 'escalation' | 'question';
    readonly id: string;
}

/**
 * AW-20: the platform facts behind the first-hour checklist, read for one
 * person in one workspace scope. Each read stops at the first match, and none
 * of them writes anything.
 */
@Injectable()
export class OnboardingFactsRepository {
    constructor(
        @InjectRepository(Task) private readonly tasks: Repository<Task>,
        @InjectRepository(AgentActionProposal)
        private readonly proposals: Repository<AgentActionProposal>,
        @InjectRepository(AgentEscalation)
        private readonly escalations: Repository<AgentEscalation>,
        @InjectRepository(InboxItem)
        private readonly inboxItems: Repository<InboxItem>,
    ) {}

    /** A Task of this person that is done, or that has a completed run. */
    async findShippedTask(userId: string, scope: OwnershipScope): Promise<OnboardingFact | null> {
        const done = await this.tasks.findOne({
            select: { id: true },
            where: ownershipWhereWith<Task>(userId, scope, { status: TaskStatus.DONE }),
        });
        if (done) return { kind: 'task', id: done.id };

        const query = this.tasks
            .createQueryBuilder('task')
            .select('run.id', 'runId')
            .innerJoin(AgentRun, 'run', 'run.taskId = task.id AND run.status = :completed', {
                completed: 'completed',
            })
            .where('task.userId = :userId', { userId })
            .limit(1);
        const ownership = ownershipSqlPredicate('task', scope);
        if (ownership) query.andWhere(ownership.clause, ownership.parameters);

        const run = await query.getRawOne<{ runId: string }>();
        if (!run) return null;
        return { kind: 'run', id: run.runId };
    }

    /**
     * A decision this person made themselves. One that a guardrail approved or
     * the platform closed carries no person, so it does not count.
     */
    async findAnsweredDecision(
        userId: string,
        scope: OwnershipScope,
    ): Promise<OnboardingFact | null> {
        const approval = await this.proposals.findOne({
            select: { id: true },
            where: ownershipWhereWith<AgentActionProposal>(userId, scope, {
                status: In(['approved', 'rejected']),
                decidedById: userId,
            }),
        });
        if (approval) return { kind: 'approval', id: approval.id };

        const escalation = await this.escalations.findOne({
            select: { id: true },
            where: ownershipWhereWith<AgentEscalation>(userId, scope, {
                status: 'resolved',
                resolvedByUserId: userId,
            }),
        });
        if (escalation) return { kind: 'escalation', id: escalation.id };

        const question = await this.inboxItems.findOne({
            select: { id: true },
            where: ownershipWhereWith<InboxItem>(userId, scope, {
                kind: 'question',
                status: 'answered',
            }),
        });
        if (!question) return null;
        return { kind: 'question', id: question.id };
    }

    /**
     * What waits on this person now: approvals, escalations and the questions
     * of an Agent. Home lists the same three as decisions.
     */
    async countOpenDecisions(userId: string, scope: OwnershipScope): Promise<number> {
        const [pendingApprovals, openEscalations, openQuestions] = await Promise.all([
            this.proposals.count({
                where: ownershipWhereWith<AgentActionProposal>(userId, scope, {
                    status: 'pending',
                }),
            }),
            this.escalations.count({
                where: ownershipWhereWith<AgentEscalation>(userId, scope, { status: 'open' }),
            }),
            this.inboxItems.count({
                where: ownershipWhereWith<InboxItem>(userId, scope, {
                    kind: 'question',
                    status: 'open',
                }),
            }),
        ]);
        return pendingApprovals + openEscalations + openQuestions;
    }
}
