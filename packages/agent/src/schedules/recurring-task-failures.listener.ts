import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ActivityLogService } from '../activity-log/activity-log.service';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../database/agent-run-terminal.event';
import { ownershipScopeOf } from '../database/ownership-scope';
import {
    AgentRunRepository,
    ATTENTION_REASON_STALE_PARKED,
} from '../database/repositories/agent-run.repository';
import { TaskRepository } from '../database/repositories/task.repository';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import type { AgentRun } from '../entities/agent-run.entity';
import type { Task } from '../entities/task.entity';
import {
    NotificationService,
    type TaskScheduleFailureNotice,
} from '../notifications/notification.service';
import { withTaskTitle } from '../tasks-domain/task-activity-details';
import { isAgentReviewRunScope } from '../tasks-domain/task-agent-review';
import { isFleetSessionScheduleTask } from '../tasks-domain/task-session-schedule.port';
import { sanitizeDescription } from '../utils/sanitize.util';
import { redactSecrets } from '../utils/secret-scan';
import {
    SCHEDULE_FAILURES_BEFORE_NOTICE,
    SCHEDULE_FAILURES_BEFORE_PAUSE,
} from './recurring-task-failures';

const LAST_ERROR_MAX_CHARS = 500;
/** A fire has one run per Agent and a few retries; only the newest ones say how it ended. */
const RUNS_OF_A_FIRE_MAX = 50;
/** MySQL keeps the time of the last failed fire in whole seconds, so it can differ from the fire's own. */
const SAME_FIRE_TOLERANCE_MS = 1000;

export type FireOutcome = 'worked' | 'failed' | 'unknown';

type EndedRun = Pick<AgentRun, 'status' | 'delegationScope' | 'attentionReason'>;
type FireRun = EndedRun & Pick<AgentRun, 'agentId' | 'triggerKind'>;

/**
 * A schedule's fire works through a `task` run or, for an Agent-session schedule on a computer,
 * a `session` run. A session somebody opens on any other Task is their own work, not a fire.
 */
function isRunOfFire(run: Pick<AgentRun, 'triggerKind'>, fire: Pick<Task, 'labels'>): boolean {
    if (run.triggerKind === 'session') return isFleetSessionScheduleTask(fire);
    return run.triggerKind === 'task';
}

/**
 * What an ended run says about the fire that started it. A cancelled run, a run the sweeper parked
 * because it went silent, and a run that only reviewed the result say nothing about the schedule.
 */
export function fireOutcomeOf(run: EndedRun): FireOutcome {
    if (isAgentReviewRunScope(run.delegationScope)) return 'unknown';
    if (run.status === 'failed') return 'failed';
    if (run.status !== 'completed') return 'unknown';
    if (run.attentionReason === ATTENTION_REASON_STALE_PARKED) return 'unknown';
    return 'worked';
}

/**
 * Whether a whole fire worked: every one of its runs has ended, at least one Agent did its part,
 * and the last word of no Agent is a failure. A second try that works makes up for the first.
 */
export function didFireWork(
    runsNewestFirst: readonly FireRun[],
    fire: Pick<Task, 'labels'>,
): boolean {
    const lastWordByAgent = new Map<string, FireOutcome>();
    for (const run of runsNewestFirst) {
        if (!isRunOfFire(run, fire)) continue;
        if (isAgentReviewRunScope(run.delegationScope)) continue;
        const isOpen = run.status === 'queued' || run.status === 'running';
        if (isOpen) return false;
        const outcome = fireOutcomeOf(run);
        if (outcome === 'unknown') continue;
        if (!lastWordByAgent.has(run.agentId)) lastWordByAgent.set(run.agentId, outcome);
    }
    const lastWords = [...lastWordByAgent.values()];
    return lastWords.length > 0 && !lastWords.includes('failed');
}

/** The run's error as the Schedules page may show it: without credentials, and short. */
export function storableFireError(message: string | null | undefined): string | null {
    const text = message?.trim();
    if (!text) return null;
    return sanitizeDescription(redactSecrets(text).cleaned, LAST_ERROR_MAX_CHARS) || null;
}

/**
 * Failing schedules (AW-10 FR-69, FR-71): when a run of a recurring Task ends, count the failures
 * in a row on the template, tell its owner at two, and pause it at five. A fire that starts two
 * Agents has failed when one of them failed, in whatever order they end.
 *
 * It listens to the one event every path to a finished run raises (the worker, the computers, a
 * refused dispatch, the sweeper), so no path is forgotten. Best-effort by contract of that event:
 * a failure here is logged and never touches the run.
 */
@Injectable()
export class RecurringTaskFailuresListener {
    private readonly logger = new Logger(RecurringTaskFailuresListener.name);

    constructor(
        private readonly runs: AgentRunRepository,
        private readonly tasks: TaskRepository,
        @Optional() private readonly notifications?: NotificationService,
        @Optional() private readonly activityLog?: ActivityLogService,
    ) {}

    @OnEvent(AGENT_RUN_TERMINAL_EVENT, { suppressErrors: true })
    async handleRunTerminal(event: AgentRunTerminalEvent): Promise<void> {
        const run = await this.runs.findById(event.runId);
        if (!run?.taskId) return;
        if (isAgentReviewRunScope(run.delegationScope)) return;

        const fire = await this.tasks.findById(run.taskId);
        const templateId = fire?.parentRecurringTaskId;
        if (!fire || !templateId) return;
        if (!isRunOfFire(run, fire)) return;

        // A run that was cancelled can be the last one of a fire whose other Agent worked.
        if (fireOutcomeOf(run) !== 'failed') {
            await this.endFailuresIfFireWorked(templateId, fire);
            return;
        }
        const template = await this.tasks.recordRecurrenceFailure(templateId, {
            firedAt: fire.createdAt,
            error: storableFireError(run.errorMessage),
        });
        if (!template) return;
        await this.tellOrPause(template, fire, run.id);
    }

    /**
     * One fire counts as one, whichever of its Agents ends last. The streak is read before the
     * runs: a failure counted after this read makes the write below miss.
     */
    private async endFailuresIfFireWorked(templateId: string, fire: Task): Promise<void> {
        const template = await this.tasks.findById(templateId);
        const streak = template?.recurrenceFailureStreak ?? 0;
        if (!template || streak === 0) return;
        const runs = await this.runs.findRecentForTask(fire.id, RUNS_OF_A_FIRE_MAX);
        if (!didFireWork(runs, fire)) return;

        const lastFailedAt = template.recurrenceLastFailedFireAt?.getTime() ?? 0;
        const failedLaterByMs = lastFailedAt - fire.createdAt.getTime();
        const hasNewerFailure = failedLaterByMs >= SAME_FIRE_TOLERANCE_MS;
        const remaining = hasNewerFailure ? 1 : 0;
        await this.tasks.endRecurrenceFailures(templateId, streak, remaining);
    }

    private async tellOrPause(template: Task, fire: Task, runId: string): Promise<void> {
        const failures = template.recurrenceFailureStreak;
        const notice: TaskScheduleFailureNotice = {
            userId: template.userId,
            templateId: template.id,
            scheduleName: template.title,
            failedTaskId: fire.id,
            failures,
            pausesAfter: SCHEDULE_FAILURES_BEFORE_PAUSE,
            error: template.recurrenceLastError ?? null,
        };
        if (failures === SCHEDULE_FAILURES_BEFORE_NOTICE) {
            await this.notify(() => this.notifications?.notifyTaskScheduleFailing(notice));
            return;
        }
        if (failures < SCHEDULE_FAILURES_BEFORE_PAUSE) return;
        const paused = await this.tasks.casAutoPauseRecurrence(
            template.id,
            SCHEDULE_FAILURES_BEFORE_PAUSE,
            new Date(),
        );
        if (!paused) return;
        await this.recordPause(template, fire, runId);
        await this.notify(() => this.notifications?.notifyTaskSchedulePaused(notice));
    }

    private async notify(send: () => Promise<void> | undefined): Promise<void> {
        try {
            await send();
        } catch (err) {
            this.logger.warn(`Notice about a failing schedule was not sent: ${err}`);
        }
    }

    private async recordPause(template: Task, fire: Task, runId: string): Promise<void> {
        if (!this.activityLog) return;
        const scope = ownershipScopeOf(template);
        const failures = template.recurrenceFailureStreak;
        try {
            await this.activityLog.log({
                userId: template.userId,
                tenantId: scope.tenantId,
                organizationId: scope.organizationId,
                actionType: ActivityActionType.SCHEDULE_AUTO_PAUSED,
                action: ActivityActionType.SCHEDULE_AUTO_PAUSED,
                status: ActivityStatus.COMPLETED,
                summary: `Paused ${template.slug} after ${failures} failures in a row`,
                details: withTaskTitle(
                    {
                        source: 'schedule',
                        scheduleId: `recurring_task:${template.id}`,
                        failures,
                        error: template.recurrenceLastError ?? null,
                        instanceId: fire.id,
                        instanceSlug: fire.slug,
                        runId,
                        before: { status: 'active' },
                        after: { status: 'paused' },
                        resourceType: 'task',
                        resourceId: template.id,
                    },
                    template.title,
                ),
            });
        } catch (err) {
            this.logger.warn(`Pause of schedule ${template.id} was not recorded: ${err}`);
        }
    }
}
