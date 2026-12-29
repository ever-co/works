import { createHash } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { NotificationService } from '../notifications/notification.service';
import {
    NotificationCategory,
    NotificationType,
    type CreateNotificationDto,
} from '../entities/notification.types';
import { TaskWatcherRepository } from '../database/repositories/task-side.repositories';
import { RecordAccessPolicy } from '../record-visibility/record-access-policy.service';
import { AgentRepository } from '../database/repositories/agent.repository';
import { UserRepository } from '../database/repositories/user.repository';
import { AGENT_REVIEW_DIFF_MAX_FILES } from './task-agent-review';
import { canHelpToAskAgain, type AgentReviewProblem } from './task-agent-last-review';
import type { NotificationTextValue } from '@ever-works/contracts';
import { phrase } from '../notifications/notification-texts';
import { chatAuthorNamesFrom } from './task-chat-author-names';
import { taskNoticeText } from './task-notice-text';

export type TaskNotificationEvent =
    | 'task_assigned'
    | 'task_mentioned'
    | 'task_status_changed'
    // Spec 5.5 — a Task in review waits for this person's approval, or for their review
    // (`extra.ask: 'review'`).
    | 'task_approval_requested'
    // A reviewer asked for changes: the Task's owner decides what happens next.
    | 'task_changes_requested'
    // An Agent asked to approve gave no answer (`extra.problem`, an `AgentReviewProblem`).
    | 'task_agent_review_not_run'
    | 'task_blocked'
    | 'task_due_soon'
    | 'task_recurrence_fired'
    // Schedule modes — a scheduled/recurring dispatch found NO resolvable
    // agent; the task is waiting for a human instead of silently skipped.
    | 'task_run_no_agent'
    // Task board: in progress, nothing running, no change for days.
    | 'task_stalled';

export interface TaskNotificationContext {
    taskId: string;
    taskSlug: string;
    taskTitle: string;
    actorUserId?: string;
    actorAgentSlug?: string;
    /** The Agent that did it, named by its own name. */
    actorAgentId?: string;
    /** An Agent did it, and nobody knows which one. */
    isByAgent?: boolean;
    /** No person and no Agent did it: a rule or the platform. */
    isAutomatic?: boolean;
    fromStatus?: string;
    toStatus?: string;
    /**
     * When the Task moved, in milliseconds. It tells the same move made twice apart, for example
     * a Task sent back from review and handed in again.
     */
    movedAt?: number;
    /** Review-fix C7 dedup discriminator for `task_blocked` events. */
    blockerTaskId?: string;
    /** Review-fix C7 dedup discriminator for `task_recurrence_fired` events. */
    occurrenceCount?: number;
    /** A person who was just told about the same move in other words. */
    alreadyToldUserId?: string;
    extra?: Record<string, unknown>;
}

const TYPE_BY_EVENT: Record<TaskNotificationEvent, NotificationType> = {
    task_assigned: NotificationType.INFO,
    task_mentioned: NotificationType.INFO,
    task_status_changed: NotificationType.INFO,
    task_approval_requested: NotificationType.WARNING,
    task_changes_requested: NotificationType.WARNING,
    task_agent_review_not_run: NotificationType.WARNING,
    task_blocked: NotificationType.WARNING,
    task_due_soon: NotificationType.WARNING,
    task_recurrence_fired: NotificationType.INFO,
    task_run_no_agent: NotificationType.WARNING,
    task_stalled: NotificationType.WARNING,
};

/**
 * These notices say "you" to one person or ask something of the people named, so the people who
 * watch the Task don't get them.
 */
const EVENTS_FOR_ONE_PERSON: ReadonlySet<TaskNotificationEvent> = new Set([
    'task_assigned',
    'task_mentioned',
    'task_approval_requested',
    'task_changes_requested',
    'task_agent_review_not_run',
]);

function isAskedToReview(ctx: TaskNotificationContext): boolean {
    return ctx.extra?.ask === 'review';
}

const UNKNOWN_ACTOR = 'Someone';
const UNKNOWN_AGENT = 'An Agent';

/** Somebody without a name is a phrase the reader sees in their own language. */
function actorValue(actor: string): NotificationTextValue | null {
    if (actor === UNKNOWN_ACTOR) return null;
    if (actor === UNKNOWN_AGENT) return phrase('anAgent');
    return actor;
}

/** What a Task in review waits for, to the person it waits for. */
function askMessage(ctx: TaskNotificationContext, actor: string): string {
    const isReview = isAskedToReview(ctx);
    let what = 'you to approve or reject it';
    if (isReview) what = 'your review';
    const isFromMove = ctx.toStatus !== undefined;
    const isByKnownActor = actor !== UNKNOWN_ACTOR;
    if (isFromMove && isByKnownActor) {
        return `${actor} moved "${ctx.taskTitle}" to review. It waits for ${what}.`;
    }
    const isAskedDirectly = isReview && !isFromMove;
    if (isAskedDirectly && ctx.actorUserId) {
        return `${actor} asks you to review "${ctx.taskTitle}".`;
    }
    return `"${ctx.taskTitle}" is in review and waits for ${what}.`;
}

function moveMessage(ctx: TaskNotificationContext, actor: string): string {
    const way = `from ${ctx.fromStatus ?? '?'} to ${ctx.toStatus ?? '?'}`;
    if (ctx.isAutomatic) return `"${ctx.taskTitle}" was moved ${way} automatically.`;
    return `${actor} moved "${ctx.taskTitle}" ${way}.`;
}

/** A Task that no person and no Agent blocked just is blocked. */
function blockedMessage(ctx: TaskNotificationContext, actor: string): string {
    if (actor === UNKNOWN_ACTOR) return `"${ctx.taskTitle}" is blocked.`;
    return `${actor} moved "${ctx.taskTitle}" to blocked.`;
}

const REVIEW_NOT_RUN: Record<AgentReviewProblem, string> = {
    'agent-gone': 'did not run: the Agent no longer exists',
    'own-work': 'did not run: the Agent worked on the Task itself',
    'no-runtime': 'did not run: nothing is set up here to run Agents',
    'own-computer':
        'did not run: the Agent works on your own computer, and reviews cannot run there',
    'not-started': 'did not run: it could not be started',
    'run-failed': 'stopped with an error',
    stopped: 'was stopped',
    'no-answer': 'ended without an answer',
    'new-commit': 'was about an older commit',
    'too-large': `did not run: the pull request has more than ${AGENT_REVIEW_DIFF_MAX_FILES} changed files or too much text`,
    'unreadable-file': 'did not run: a changed file has no readable text, for example a picture',
    'no-changes': 'did not run: the pull request has no changes',
    'no-pull-request': 'did not run: the Task has no pull request',
    'pull-request-closed': 'did not run: the pull request is closed',
    'reviews-used-up': 'did not run: the Task has used all its automatic reviews',
    'switched-off': 'did not run: reviews by Agents are switched off here',
    'not-readable': 'did not run: the pull request could not be read',
};

/** What the event is about: one review, or everything a plan ruled out for the same reason. */
function reviewNotRunKey(extra: TaskNotificationContext['extra']): string {
    if (extra?.reviewId) return `review:${String(extra.reviewId)}`;
    return `${String(extra?.problem ?? '')}:${String(extra?.planKey ?? '')}`;
}

function reviewNotRunMessage(ctx: TaskNotificationContext): string {
    const problem = ctx.extra?.problem as AgentReviewProblem | undefined;
    const what = REVIEW_NOT_RUN[problem ?? 'not-started'] ?? REVIEW_NOT_RUN['not-started'];
    const agentName = ctx.extra?.agentName;
    const by = typeof agentName === 'string' && agentName ? ` by ${agentName}` : '';
    const mayAskAgain = !problem || canHelpToAskAgain(problem);
    const wayOut = mayAskAgain
        ? 'to ask again or to choose somebody else'
        : 'to choose somebody else';
    return `The review of "${ctx.taskTitle}"${by} ${what}. Open the Task ${wayOut}.`;
}

/** The width of `notifications.deduplicationKey`. PostgreSQL refuses a longer one. */
const DEDUP_KEY_MAX_CHARS = 100;

/** Two ids in one key are too long for the column: a digest stands for what does not fit. */
function dedupKeyOf(taskId: string, event: TaskNotificationEvent, discriminator: string): string {
    const key = `task:${taskId}:${event}:${discriminator}`;
    if (key.length <= DEDUP_KEY_MAX_CHARS) return key;
    const digest = createHash('sha256').update(key).digest('hex');
    return `task:${taskId}:${digest.slice(0, 48)}`;
}

/**
 * Tasks feature — Phase 18.4.
 *
 * Thin wrapper around `NotificationService.create()` that maps
 * Task-domain events to in-app notification rows. Computes the
 * recipient set from `TaskWatcherRepository.findByTaskId` + (the
 * event's primary user, e.g. the assignee). Deduplicates the
 * recipient set on userId so a watcher who also got assigned only
 * gets one notification.
 *
 * The email side rides on the recipient's `User.emailAgentAlerts /
 * emailTaskNotifications` flags — `NotificationService.create()`
 * is the call site that consults those flags (it already does
 * so for other categories), so this wrapper doesn't need to
 * fork the dispatch.
 */
@Injectable()
export class TaskNotificationService {
    private readonly logger = new Logger(TaskNotificationService.name);

    constructor(
        private readonly watchers: TaskWatcherRepository,
        @Optional() private readonly notifications?: NotificationService,
        // Appended LAST + @Optional: without it nobody but the owner can read a Task, so
        // nobody else can have started to watch it.
        @Optional() private readonly accessPolicy?: RecordAccessPolicy,
        @Optional() private readonly users?: UserRepository,
        @Optional() private readonly agents?: AgentRepository,
    ) {}

    async emit(
        event: TaskNotificationEvent,
        context: TaskNotificationContext,
        recipientUserIds: string[] = [],
    ): Promise<number> {
        return (await this.emitCounted(event, context, recipientUserIds)).sent;
    }

    /** True when this service can deliver at all (a notification store is bound). */
    canDeliver(): boolean {
        return !!this.notifications;
    }

    /**
     * {@link emit}, also answering how many recipients it tried, so a caller
     * that must not lose a notice (the due-soon scan, EW-P2-3) can tell a
     * partial delivery from a complete one and retry. A recipient whose notice
     * already exists (same dedup key) counts as sent.
     */
    async emitCounted(
        event: TaskNotificationEvent,
        context: TaskNotificationContext,
        recipientUserIds: string[] = [],
    ): Promise<{ sent: number; recipients: number }> {
        if (!this.notifications) return { sent: 0, recipients: 0 };
        const watcherUserIds = await this.watchersToTell(event, context.taskId);
        const uniqueRecipients = new Set<string>([...recipientUserIds, ...watcherUserIds]);
        if (context.alreadyToldUserId) {
            uniqueRecipients.delete(context.alreadyToldUserId);
        }
        if (uniqueRecipients.size === 0) return { sent: 0, recipients: 0 };

        const actor = await this.actorName(context);
        const title = this.formatTitle(event, context);
        const type = TYPE_BY_EVENT[event];
        // Review-fix C7: the dedup key must be unique per FIRING of an
        // event, not per event-type. With the old `task:<id>:<event>`
        // shape, NotificationService.create's existing-row dedup would
        // silently swallow every status-change after the first, every
        // assignment after the first, etc. We now include the most
        // distinguishing context per event type (the moment of the move for
        // status and blocked, or from→to and blockerTaskId when the caller
        // does not give it, occurrenceCount for recurrence,
        // fallback to a millisecond timestamp so each emit is unique).
        const moment = context.movedAt?.toString();
        const discriminator = (() => {
            switch (event) {
                case 'task_status_changed':
                    return moment ?? `${context.fromStatus ?? ''}->${context.toStatus ?? ''}`;
                case 'task_blocked':
                    return moment ?? context.blockerTaskId ?? context.toStatus ?? '';
                case 'task_recurrence_fired':
                    return String(context.occurrenceCount ?? '');
                case 'task_mentioned':
                    // Once per person and message: the same author may mention them again.
                    if (typeof context.extra?.messageId === 'string') {
                        return `message:${context.extra.messageId}`;
                    }
                    return context.actorAgentSlug ?? context.actorUserId ?? '';
                case 'task_assigned':
                    return context.actorAgentSlug ?? context.actorUserId ?? '';
                case 'task_due_soon': {
                    // EW-P2-3 — one notice per DEADLINE: the same due date is
                    // never noticed twice, a moved one is a new notice (even on
                    // the same day). Without a date, fall back to per-day.
                    const dueAt = context.extra?.dueAt;
                    return typeof dueAt === 'string' && dueAt.length > 0
                        ? `due:${dueAt}`
                        : new Date().toISOString().slice(0, 10);
                }
                case 'task_agent_review_not_run':
                    return reviewNotRunKey(context.extra);
                case 'task_stalled':
                    // One notice per standstill: the last change names it, so a Task that
                    // moves and stops again is noticed again.
                    return `since:${String(context.extra?.lastChangedAt ?? '')}`;
                default:
                    return String(Date.now());
            }
        })();
        const dedupKey = dedupKeyOf(context.taskId, event, discriminator);

        let sent = 0;
        for (const userId of uniqueRecipients) {
            const isMove = context.toStatus !== undefined;
            const isOwnMove = isMove && userId === context.actorUserId;
            let reads = actor;
            if (isOwnMove) reads = 'You';
            const message = this.formatMessage(event, context, reads);
            const text = taskNoticeText(event, context, actorValue(actor), { title, message });
            const dto: CreateNotificationDto = {
                userId,
                type,
                category: NotificationCategory.TASK,
                title,
                message,
                actionUrl: `/tasks/${context.taskId}`,
                actionLabel: 'Open Task',
                metadata: {
                    event,
                    taskId: context.taskId,
                    taskSlug: context.taskSlug,
                    actorUserId: context.actorUserId,
                    actorAgentSlug: context.actorAgentSlug,
                    ...(context.actorAgentId ? { actorAgentId: context.actorAgentId } : {}),
                    fromStatus: context.fromStatus,
                    toStatus: context.toStatus,
                    ...(context.extra ?? {}),
                    text,
                },
                deduplicationKey: dedupKey,
                isPersistent: false,
            };
            try {
                await this.notifications.create(dto);
                sent += 1;
            } catch (err) {
                this.logger.warn(`Failed to emit ${event} to user ${userId}: ${err}`);
            }
        }
        return { sent, recipients: uniqueRecipients.size };
    }

    /**
     * Who hears about the event because they watch the Task. Somebody who put themselves on it is
     * told only while they may still read it: a notice carries the title.
     */
    private async watchersToTell(event: TaskNotificationEvent, taskId: string): Promise<string[]> {
        if (EVENTS_FOR_ONE_PERSON.has(event)) return [];
        const watchers = await this.watchers.findByTaskId(taskId).catch(() => []);
        const selfAdded = watchers.filter((watcher) => watcher.selfAdded);
        if (selfAdded.length === 0 || !this.accessPolicy) {
            return watchers.map((watcher) => watcher.userId);
        }
        const readers = await this.accessPolicy
            .taskReadersAmong(
                taskId,
                selfAdded.map((watcher) => watcher.userId),
            )
            .catch((err) => {
                this.logger.warn(`Could not check who may read task ${taskId}: ${err}`);
                return new Set<string>();
            });
        return watchers
            .filter((watcher) => !watcher.selfAdded || readers.has(watcher.userId))
            .map((watcher) => watcher.userId);
    }

    /**
     * Who did it, as the recipient reads it. A person without a name to show, a deleted
     * account and a failed read are all "Someone", never the account's id.
     */
    private async actorName(context: TaskNotificationContext): Promise<string> {
        if (context.actorAgentSlug) return `Agent @${context.actorAgentSlug}`;
        const names = chatAuthorNamesFrom(this.users, this.agents);
        if (context.actorAgentId) {
            return (await names.nameOf('agent', context.actorAgentId)) ?? UNKNOWN_AGENT;
        }
        if (context.isByAgent) return UNKNOWN_AGENT;
        if (!context.actorUserId) return UNKNOWN_ACTOR;
        const name = await names.nameOf('user', context.actorUserId);
        return name ?? UNKNOWN_ACTOR;
    }

    private formatTitle(event: TaskNotificationEvent, ctx: TaskNotificationContext): string {
        switch (event) {
            case 'task_assigned':
                return `Assigned: ${ctx.taskSlug}`;
            case 'task_mentioned':
                return `Mentioned in ${ctx.taskSlug}`;
            case 'task_status_changed':
                return `${ctx.taskSlug} → ${ctx.toStatus ?? 'updated'}`;
            case 'task_approval_requested':
                if (isAskedToReview(ctx)) return `${ctx.taskSlug} waits for your review`;
                return `${ctx.taskSlug} waits for your approval`;
            case 'task_changes_requested':
                return `Changes asked for: ${ctx.taskSlug}`;
            case 'task_agent_review_not_run':
                return `${ctx.taskSlug} was not reviewed`;
            case 'task_blocked':
                return `${ctx.taskSlug} blocked`;
            case 'task_due_soon':
                return `${ctx.taskSlug} due soon`;
            case 'task_recurrence_fired':
                return `New recurrence: ${ctx.taskSlug}`;
            case 'task_run_no_agent':
                return `${ctx.taskSlug} needs an agent`;
            case 'task_stalled':
                return `${ctx.taskSlug} has not moved in ${String(ctx.extra?.days ?? '')} days`;
        }
    }

    private formatMessage(
        event: TaskNotificationEvent,
        ctx: TaskNotificationContext,
        actor: string,
    ): string {
        switch (event) {
            case 'task_assigned':
                return `${actor} assigned you to "${ctx.taskTitle}".`;
            case 'task_mentioned':
                return `${actor} mentioned you in "${ctx.taskTitle}".`;
            case 'task_status_changed':
                return moveMessage(ctx, actor);
            case 'task_approval_requested':
                return askMessage(ctx, actor);
            case 'task_changes_requested':
                return `${actor} reviewed "${ctx.taskTitle}" and asks for changes. Open the Task to read them.`;
            case 'task_agent_review_not_run':
                return reviewNotRunMessage(ctx);
            case 'task_blocked':
                return blockedMessage(ctx, actor);
            case 'task_due_soon':
                return `"${ctx.taskTitle}" is due soon.`;
            case 'task_recurrence_fired':
                return `A new instance of recurring Task "${ctx.taskTitle}" was created.`;
            case 'task_run_no_agent':
                return `Scheduled Task "${ctx.taskTitle}" fired but has no Agent to run it — assign one to dispatch it.`;
            case 'task_stalled':
                return `"${ctx.taskTitle}" is in progress, but nothing is running for it. Open it to see where it stopped.`;
        }
    }
}
