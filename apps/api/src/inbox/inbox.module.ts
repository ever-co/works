import { Global, Module } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import { CacheEntry } from '@ever-works/agent/entities';
import {
    InboxModule as AgentInboxModule,
    InboxService,
    INBOX_PRODUCER,
    INBOX_TASK_THREAD,
    type InboxProducer,
    type InboxTaskThread,
} from '@ever-works/agent/inbox';
import {
    renderTaskThreadPost,
    taskThreadPost,
    TaskChatService,
    TASK_QUESTION_ANSWER_PORT,
    type TaskQuestionAnswerPort,
} from '@ever-works/agent/tasks-domain';
import { AuthModule } from '../auth/auth.module';
import { InboxController } from './inbox.controller';
import { InboxDecisionSweepCronService } from './inbox-decision-sweep-cron.service';

/**
 * Inbox (operator message center) — api-side module exposing
 * `/api/inbox` and binding the `INBOX_PRODUCER` token.
 *
 * `@Global()` for the same reason as the api-side AgentsModule: the
 * producers that consume the token (`AgentEscalationService`,
 * `AgentApprovalsService`, `InboxBudgetAlertListener`) live in OTHER
 * modules that must not import the inbox graph — their reach into the
 * inbox is `@Optional() @Inject(INBOX_PRODUCER)` on a leaf token file.
 * Without @Global() those injections silently resolve to undefined in
 * production and no escalation / proposal ever mirrors into the inbox
 * despite every unit test passing.
 *
 * ## Why the binding is a LAZY factory and not `useExisting`
 *
 * `INBOX_PRODUCER` and `InboxService` form a real dependency CYCLE:
 * `InboxService` injects `AgentApprovalsService` + `AgentEscalationService`
 * (the reply router proxies decisions to them), and both of those inject
 * `@Optional() @Inject(INBOX_PRODUCER)` (the create-time mirror). Bound
 * with `useExisting: InboxService`, Nest's instance loader has to finish
 * constructing InboxService to satisfy the token, and has to satisfy the
 * token to finish constructing AgentApprovalsService — so
 * `ApplicationContext.init()` NEVER SETTLES. Not a crash, not a warning:
 * `apps/api` hangs before it listens, the pod never turns ready, and the
 * only symptom is a rollout that silently never completes. `@Optional()`
 * does not save it — optional covers a MISSING provider, not a pending
 * one.
 *
 * Resolving `InboxService` lazily through `ModuleRef` at CALL time breaks
 * the construction-time edge (the factory's only dependency is ModuleRef)
 * while keeping the producer a true singleton pass-through. Pinned by
 * `__tests__/inbox.module.spec.ts`.
 */
@Global()
@Module({
    imports: [AgentInboxModule, AuthModule, TypeOrmModule.forFeature([CacheEntry])],
    controllers: [InboxController],
    providers: [
        // The half-hourly clean-up and the lock that keeps it to one replica.
        InboxDecisionSweepCronService,
        DistributedTaskLockService,
        {
            provide: INBOX_PRODUCER,
            inject: [ModuleRef],
            useFactory: (moduleRef: ModuleRef): InboxProducer => {
                // Resolved on first use — long after bootstrap, so the
                // cycle above never has to be satisfied eagerly.
                const inbox = () => moduleRef.get(InboxService, { strict: false });
                return {
                    escalationRaised: (input) => inbox().escalationRaised(input),
                    proposalPending: (input) => inbox().proposalPending(input),
                    notice: (userId, input) => inbox().notice(userId, input),
                    // Self-build slice Q — the fleet reconciler's question path.
                    questionRaised: (input) => inbox().questionRaised(input),
                    // My Decisions — a decision taken through another door
                    // (escalation endpoint, Task page, chat tool, approvals
                    // endpoints) closes its Inbox mirror too.
                    escalationResolved: (input) => inbox().escalationResolved(input),
                    proposalDecided: (input) => inbox().proposalDecided(input),
                    proposalDropped: (proposalId) => inbox().proposalDropped(proposalId),
                    proposalReminder: (proposalId, reminder) =>
                        inbox().proposalReminder(proposalId, reminder),
                };
            },
        },
        {
            // A Task chat message answers the run's parked owner question through
            // the Inbox reply path. Lazy for the same reason as the producer above:
            // TaskChatService must not wait on a fully constructed InboxService.
            provide: TASK_QUESTION_ANSWER_PORT,
            inject: [ModuleRef],
            useFactory: (moduleRef: ModuleRef): TaskQuestionAnswerPort => ({
                answerParkedQuestion: (input) =>
                    moduleRef.get(InboxService, { strict: false }).answerParkedTaskQuestion(input),
            }),
        },
        {
            // The other way round: an answer that was taken back is told to the
            // Task's thread, as a line of the platform. Lazy for the same reason.
            provide: INBOX_TASK_THREAD,
            inject: [ModuleRef],
            useFactory: (moduleRef: ModuleRef): InboxTaskThread => ({
                answerWithdrawn: async ({ userId, taskId, question }) => {
                    const chat = moduleRef.get(TaskChatService, { strict: false });
                    const line = taskThreadPost('answerWithdrawn', { question });
                    await chat.post(userId, {
                        taskId,
                        authorType: 'system',
                        authorId: null,
                        body: renderTaskThreadPost(line),
                        messageKey: line.key,
                        messageParams: line.params ?? null,
                    });
                },
                approvedActionFinished: async ({ userId, taskId, action, done }) => {
                    const chat = moduleRef.get(TaskChatService, { strict: false });
                    const leaf = done ? 'approvedActionDone' : 'approvedActionFailed';
                    const line = taskThreadPost(leaf, { action });
                    await chat.post(userId, {
                        taskId,
                        authorType: 'system',
                        authorId: null,
                        body: renderTaskThreadPost(line),
                        messageKey: line.key,
                        messageParams: line.params ?? null,
                    });
                },
            }),
        },
    ],
    exports: [INBOX_PRODUCER, TASK_QUESTION_ANSWER_PORT, INBOX_TASK_THREAD],
})
export class InboxApiModule {}
