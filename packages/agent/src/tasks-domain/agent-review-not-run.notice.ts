import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../database/agent-run-terminal.event';
import { AgentRepository } from '../database/repositories/agent.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { TaskAgentReviewRepository } from '../database/repositories/task-agent-review.repository';
import { TaskRepository } from '../database/repositories/task.repository';
import type { TaskAgentReview } from '../entities/task-agent-review.entity';
import { TaskStatus, type Task } from '../entities/task.entity';
import { agentReviewProblem, type AgentReviewProblem } from './task-agent-last-review';
import { TaskNotificationService } from './task-notification.service';

/** Somebody did this on purpose, or the platform reviews the new commit by itself. */
const NO_NEWS: ReadonlySet<AgentReviewProblem> = new Set(['stopped', 'new-commit']);

/** A new commit does not change these, so they are told once for the Task. */
const FOR_THE_WHOLE_TASK: ReadonlySet<AgentReviewProblem> = new Set([
    'agent-gone',
    'own-work',
    'reviews-used-up',
]);

/** An Agent that was asked to approve and gets no review. */
export interface AgentReviewNotStarted {
    reviewerAgentId: string;
    problem: AgentReviewProblem;
}

/**
 * Tells the owner of a Task in review that the Agent asked to approve it gave no answer, because
 * the Task would otherwise wait for it without a word.
 *
 * Asked by the review service when a run could not be started, and by the event of an ended run
 * for a review that started and stopped. Both can happen to one review: the notice carries its id,
 * so its owner gets it once. A review that was never started has no id, and is told once for each
 * plan.
 */
@Injectable()
export class AgentReviewNotRunNotice {
    private readonly logger = new Logger(AgentReviewNotRunNotice.name);

    constructor(
        private readonly reviews: TaskAgentReviewRepository,
        private readonly tasks: TaskRepository,
        @Optional() private readonly notifications?: TaskNotificationService,
        @Optional() private readonly runs?: AgentRunRepository,
        @Optional() private readonly agents?: AgentRepository,
    ) {}

    @OnEvent(AGENT_RUN_TERMINAL_EVENT, { suppressErrors: true })
    async handleRunTerminal(event: AgentRunTerminalEvent): Promise<void> {
        if (!this.notifications || event.status === 'cancelled') return;
        await this.safely(event.runId, async () => {
            const review = await this.reviews.findByRunId(event.runId);
            if (review) await this.tellAbout(review);
        });
    }

    /** Never throws: a lost notice must not undo the work that led to it. */
    async tell(reviewId: string): Promise<void> {
        if (!this.notifications) return;
        await this.safely(reviewId, async () => {
            const review = await this.reviews.findById(reviewId);
            if (review) await this.tellAbout(review);
        });
    }

    /** One notice for each reason. It names the Agent when the reason concerns only one. */
    async tellNotStarted(task: Task, reviews: readonly AgentReviewNotStarted[]): Promise<void> {
        if (!this.notifications) return;
        await this.safely(task.id, async () => {
            for (const problem of new Set(reviews.map((review) => review.problem))) {
                const concerned = reviews.filter((review) => review.problem === problem);
                const only = concerned.length === 1 ? concerned[0].reviewerAgentId : null;
                const isForTheTask = FOR_THE_WHOLE_TASK.has(problem);
                await this.send(task, only, {
                    problem,
                    planKey: isForTheTask ? null : (task.agentReviewPlanKey ?? null),
                });
            }
        });
    }

    private async safely(what: string, act: () => Promise<void>): Promise<void> {
        try {
            await act();
        } catch (error) {
            this.logger.warn(`No notice about the review of ${what}: ${error}`);
        }
    }

    private async tellAbout(review: TaskAgentReview): Promise<void> {
        const run = review.runId ? await this.runs?.findById(review.runId) : null;
        const problem = agentReviewProblem(review, run ?? null);
        if (!problem || NO_NEWS.has(problem)) return;
        const task = await this.tasks.findById(review.taskId);
        if (task?.status !== TaskStatus.IN_REVIEW) return;
        await this.send(task, review.reviewerAgentId, { reviewId: review.id, problem });
    }

    private async send(
        task: Task,
        agentId: string | null,
        about: { problem: AgentReviewProblem; reviewId?: string; planKey?: string | null },
    ): Promise<void> {
        const agent = agentId ? await this.agents?.findById(agentId) : null;
        await this.notifications?.emit(
            'task_agent_review_not_run',
            {
                taskId: task.id,
                taskSlug: task.slug,
                taskTitle: task.title,
                extra: { ...about, agentName: agent?.name ?? null },
            },
            [task.userId],
        );
    }
}
