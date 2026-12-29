import { task } from '@trigger.dev/sdk';
import { Logger, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { effectiveRunTimeLimitSeconds, runJobMaxDurationSeconds } from '@ever-works/contracts';
import { config } from '@ever-works/agent/config';
import { AgentRepository, AgentRunRepository } from '@ever-works/agent/database';
import {
    AgentRunService,
    AgentScheduleDispatcherService,
    computeNextHeartbeat,
    isScheduledCadence,
    nextHeartbeatAfterBudgetRefusal,
    type AgentRunContext,
    type AgentRunExecuteResult,
} from '@ever-works/agent/agents';
import { TriggerInternalModule } from '../../trigger/worker/modules/trigger-internal.module';
import { createTriggerLogger } from '../../trigger/worker/trigger-logger';
// Security: import assertUuid to validate Trigger.dev payload fields before any DB access
import { assertUuid } from '../../trigger/worker/utils/assert-uuid.utils';
import { executeWithinTimeLimit } from '../../trigger/worker/utils/run-time-limit.utils';

export interface AgentHeartbeatPayload {
    agentId: string;
    userId: string;
    runId?: string;
    /** ISO string — Date doesn't serialize cleanly across Trigger.dev. */
    scheduledFor: string;
}

/**
 * Results that are neither a success nor a failure of the Agent. A run its
 * spending cap refused never started: counted as a failure, it stopped a
 * capped Agent for good after `pauseAfterFailures` ticks, while its Budgets
 * tab promises runs come back when the next period begins. A run a person
 * interrupted says nothing about whether the Agent works either.
 */
const UNCOUNTED_HEARTBEAT_RESULTS: ReadonlySet<AgentRunExecuteResult['status']> = new Set([
    'budget-blocked',
    'interrupted',
]);

const LATER_CLAIM_SKIP_MESSAGE =
    'superseded: a later heartbeat or "Run now" of this Agent claimed it after this run, so this run did not start';

const heartbeatLogger = new Logger('AgentHeartbeat');

interface HeartbeatAgent {
    id: string;
    userId: string;
    heartbeatCadence?: string | null;
}

interface ReleaseSchedule {
    agent: HeartbeatAgent;
    nextSlot: Date | null;
}

/**
 * The Agent's schedule when this run releases it. A cadence saved while the
 * Agent was running reaches the row without a slot, because only an active
 * Agent gets one there: computed from the cadence read when the run started,
 * the release left a newly scheduled Agent with no next heartbeat, shown as
 * scheduled and never run. So the Agent is read again just before the
 * release; when that read fails, the Agent from the start is used, as before.
 */
async function scheduleAtRelease(
    agents: AgentRepository,
    agent: HeartbeatAgent,
): Promise<ReleaseSchedule> {
    const current = await currentHeartbeatAgent(agents, agent);
    return { agent: current, nextSlot: computeNextHeartbeat(current.heartbeatCadence ?? null) };
}

async function currentHeartbeatAgent(
    agents: AgentRepository,
    agent: HeartbeatAgent,
): Promise<HeartbeatAgent> {
    try {
        const fresh = await agents.findById(agent.id);
        return fresh ?? agent;
    } catch {
        return agent;
    }
}

/**
 * Release after an attempt that found its run already finished: a retry of
 * a run whose first attempt ended it. A failed run, refused by its budget or
 * not, keeps the failure count. Resetting it, as a completed run does, took
 * an Agent its failures had stopped from three failures back to none.
 */
async function releaseFinishedRun(
    agents: AgentRepository,
    agentId: string,
    nextSlot: Date | null,
    runStatus: string,
): Promise<void> {
    if (runStatus === 'failed') {
        await agents.releaseAfterUncountedRun(agentId, nextSlot, runStatus);
        return;
    }
    await agents.releaseAfterRun(agentId, nextSlot, runStatus);
}

/**
 * The slot a run that reached its end releases the Agent to. A scheduled
 * heartbeat its budget refused is tried again about an hour later, see
 * `nextHeartbeatAfterBudgetRefusal`; a "Run now" the budget refused, and
 * every other result, take the next slot.
 */
function slotAfterRun(
    cadence: string | null | undefined,
    result: AgentRunExecuteResult,
    triggerKind: string | undefined,
    scheduledFor: string,
): Date | null {
    const refusedByBudget = result.status === 'budget-blocked';
    const refusedHeartbeat = refusedByBudget && triggerKind === 'heartbeat';
    if (!refusedHeartbeat) return computeNextHeartbeat(cadence ?? null);
    return nextHeartbeatAfterBudgetRefusal(
        cadence ?? null,
        refusedSlotOf(scheduledFor),
        budgetPeriodEnd(result),
    );
}

function refusedSlotOf(scheduledFor: string): Date {
    const slot = new Date(scheduledFor);
    if (Number.isNaN(slot.getTime())) return new Date();
    return slot;
}

function budgetPeriodEnd(result: AgentRunExecuteResult): Date | null {
    const periodEnd = result.budgetCheck?.periodEnd;
    if (!periodEnd) return null;
    const end = new Date(periodEnd);
    if (Number.isNaN(end.getTime())) return null;
    return end;
}

/**
 * True when a scheduled cadence produced no next slot. A manual cadence
 * answers null by design and is released as before.
 */
function scheduleLost(cadence: string | null | undefined, nextSlot: Date | null): boolean {
    if (nextSlot !== null) return false;
    return isScheduledCadence(cadence);
}

/**
 * Released with a null slot, the Agent stayed `active` with nothing
 * scheduled and every surface read it as idle. The dispatcher pauses it
 * with the schedule as its stated reason instead, so the owner sees why.
 */
async function pauseForLostSchedule(
    appContext: INestApplicationContext,
    agent: HeartbeatAgent,
    runId: string | null,
): Promise<void> {
    const cadence = agent.heartbeatCadence;
    if (!isScheduledCadence(cadence)) return;
    const dispatcher = appContext.get(AgentScheduleDispatcherService);
    await dispatcher.pauseForUnschedulableCadence({
        agentId: agent.id,
        userId: agent.userId,
        cadence,
        runId,
    });
}

/**
 * True when a later heartbeat or "Run now" claimed the Agent of this run and
 * is still queued or running. That happens once the dispatcher's stuck sweep
 * gave up on this run and it still reached its end. Releasing the Agent then
 * ended the later claim early: the Agent read `active` while that run worked,
 * and its next slot started another run beside it. An API older than this
 * worker cannot answer the question; the release then goes ahead as it
 * always did.
 */
async function claimedAgain(runs: AgentRunRepository, runId: string | undefined): Promise<boolean> {
    if (!runId) return false;
    return laterClaimAnswer(runId, () => runs.hasLaterClaimInFlight(runId));
}

/**
 * Ends a failed run. A write the database refuses every time must not keep
 * the Agent from being released and its failure from being counted, so the
 * hook goes on as before.
 */
async function endFailedRun(
    runs: AgentRunRepository,
    runId: string,
    message: string,
): Promise<void> {
    try {
        await runs.markFailed(runId, message);
    } catch (err) {
        heartbeatLogger.warn(
            `Could not mark run ${runId} failed; releasing its Agent anyway: ${err}`,
        );
    }
}

/**
 * True when a later heartbeat or "Run now" claimed the Agent of this run,
 * however that claim ended. Asked when the run starts: the run no longer
 * holds its Agent then, and calling a model would pay for a second heartbeat
 * beside, or after, the later one. An API older than this worker cannot
 * answer; the run then starts as it always did.
 */
async function claimedSince(runs: AgentRunRepository, runId: string): Promise<boolean> {
    return laterClaimAnswer(runId, () => runs.hasLaterClaim(runId));
}

async function laterClaimAnswer(runId: string, question: () => Promise<boolean>): Promise<boolean> {
    try {
        return await question();
    } catch (err) {
        heartbeatLogger.warn(
            `Could not tell whether the Agent of run ${runId} was claimed again; going on as before: ${err}`,
        );
        return false;
    }
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 6.4.
 *
 * One-shot heartbeat run for a single Agent. The dispatcher CAS-claims
 * the Agent first (status: active → running) and only then enqueues
 * this task — so the worker is guaranteed to be the sole runner for
 * this Agent's `nextHeartbeatAt` slot.
 *
 * v1 of the worker is intentionally a placeholder: it marks the
 * persisted `AgentRun` row as started, records a TODO note, computes
 * + writes the next heartbeat slot, and releases the Agent back to
 * `active`. The real prompt-assembly + LLM + skills + tools loop
 * lands in Phase 7 (`AgentRunService.execute`).
 *
 * Failure path: if the worker throws, the `onFailure` hook marks
 * the AgentRun row as `failed`, then increments the Agent's
 * `errorCount` (auto-pausing past the threshold). Releasing the
 * lock is intentional — leaving the Agent stuck in RUNNING would
 * hide it from the dispatcher forever; the stuck-row sweep in the
 * dispatcher is a backstop, not a primary path.
 */
export const agentHeartbeatTask = task<'agent-heartbeat', AgentHeartbeatPayload>({
    id: 'agent-heartbeat',
    maxDuration: runJobMaxDurationSeconds(config.agents.getMaxRunDurationSeconds()),
    onFailure: async ({ payload, error }) => {
        if (!payload) return;
        // Security: validate payload IDs before any DB access (defense-in-depth, mirrors createTaskContext)
        assertUuid(payload.agentId, 'payload.agentId');
        assertUuid(payload.userId, 'payload.userId');
        try {
            const appContext = await NestFactory.createApplicationContext(TriggerInternalModule);
            appContext.useLogger(createTriggerLogger('AgentHeartbeat:Failure'));
            try {
                const agents = appContext.get(AgentRepository);
                const runs = appContext.get(AgentRunRepository);
                const message = error instanceof Error ? error.message : String(error);

                // Recompute next slot from cadence so retry happens at the
                // natural next fire — not "right now".
                const agent = await agents.findById(payload.agentId);
                const next = agent ? computeNextHeartbeat(agent.heartbeatCadence) : null;
                const run = payload.runId
                    ? await runs.findById(payload.runId)
                    : await runs.findInFlightForAgent(payload.agentId);
                // The run ends before the Agent is released. A resume reads the
                // run to tell whether it still holds the Agent: one that found it
                // running after the release put the Agent back to `running` with
                // nothing left to end it, until the stuck sweep.
                if (run && (run.status === 'queued' || run.status === 'running')) {
                    await endFailedRun(runs, run.id, message);
                }

                const reclaimed = await claimedAgain(runs, run?.id);
                let failure = { paused: false };
                if (!reclaimed) {
                    failure = await agents.incrementErrorCount(payload.agentId, next);
                }

                if (reclaimed) return;
                if (agent && !failure.paused) {
                    if (scheduleLost(agent.heartbeatCadence, next)) {
                        await pauseForLostSchedule(appContext, agent, run?.id ?? null);
                    }
                }
            } finally {
                await appContext.close();
            }
        } catch {
            // Best-effort — if we can't even boot the context the
            // dispatcher's stuck-running recovery will eventually
            // unstick the row at the next tick window.
        }
    },
    run: async (
        payload: AgentHeartbeatPayload,
        // NOTE: this annotation replaces the SDK RunFnParams, so anything omitted
        // here is silently invisible — which is exactly how `signal` went unused.
        //
        // `signal` stays in the type but is deliberately NOT destructured:
        // `AgentRunService` is a remote proxy here, so an `AbortSignal` would
        // SuperJSON-encode to `{}` and land API-side as a permanently
        // un-aborted object. Cancellation crosses this boundary through the
        // `agent_runs.status` poll in `createAgentRunAbortSource` instead. See
        // the full note in `agent-task-execute.task.ts`.
        { ctx }: { ctx?: { run?: { id?: string } }; signal?: AbortSignal } = {},
    ) => {
        // Security: validate payload IDs before any DB access (defense-in-depth, mirrors createTaskContext)
        assertUuid(payload.agentId, 'payload.agentId');
        assertUuid(payload.userId, 'payload.userId');
        const appContext = await NestFactory.createApplicationContext(TriggerInternalModule);
        appContext.useLogger(createTriggerLogger('AgentHeartbeat'));

        try {
            const agents = appContext.get(AgentRepository);
            const runs = appContext.get(AgentRunRepository);

            const agent = await agents.findById(payload.agentId);
            if (!agent) {
                return { status: 'skipped', reason: 'agent-not-found', agentId: payload.agentId };
            }

            const runner = appContext.get(AgentRunService);
            let run = payload.runId ? await runs.findById(payload.runId) : null;
            if (run && run.agentId !== agent.id) {
                return {
                    status: 'skipped',
                    reason: 'run-agent-mismatch',
                    agentId: payload.agentId,
                };
            }
            if (run && run.status === 'cancelled') {
                const schedule = await scheduleAtRelease(agents, agent);
                const nextSlot = schedule.nextSlot;
                const reclaimed = await claimedAgain(runs, run.id);
                if (!reclaimed) {
                    await agents.releaseAfterRun(agent.id, nextSlot, 'cancelled');
                    if (scheduleLost(schedule.agent.heartbeatCadence, nextSlot)) {
                        await pauseForLostSchedule(appContext, schedule.agent, run.id);
                    }
                }
                return {
                    status: 'skipped',
                    reason: 'run-cancelled',
                    agentId: agent.id,
                    runId: run.id,
                    nextHeartbeatAt: nextSlot?.toISOString() ?? null,
                };
            }
            if (run && run.status !== 'queued' && run.status !== 'running') {
                const schedule = await scheduleAtRelease(agents, agent);
                const nextSlot = schedule.nextSlot;
                const reclaimed = await claimedAgain(runs, run.id);
                if (!reclaimed) {
                    await releaseFinishedRun(agents, agent.id, nextSlot, run.status);
                    if (scheduleLost(schedule.agent.heartbeatCadence, nextSlot)) {
                        await pauseForLostSchedule(appContext, schedule.agent, run.id);
                    }
                }
                return {
                    status: 'skipped',
                    reason: `run-${run.status}`,
                    agentId: agent.id,
                    runId: run.id,
                    nextHeartbeatAt: nextSlot?.toISOString() ?? null,
                };
            }
            if (!run) {
                run = await runs.findInFlightForAgent(agent.id);
            }
            if (!run) {
                // DOCUMENTED dispatch-gate bypass: this is worker-side
                // bookkeeping for a job the runtime has ALREADY accepted
                // and started, not a new admission. The gate ran at
                // dispatch time (`AgentScheduleDispatcherService`); asking
                // it again here could only refuse work that is already
                // executing, which would strand the job with no run row.
                run = await runs.createQueued({
                    agentId: agent.id,
                    userId: payload.userId,
                    triggerKind: 'heartbeat',
                    // No request ALS in a Trigger worker: stamp the run from the persisted
                    // Agent, the only owner a heartbeat has (#2213 `trigger-agentrun-stamp`).
                    tenantId: agent.tenantId ?? null,
                    organizationId: agent.organizationId ?? null,
                });
            }

            // A run that starts after its Agent was claimed again would run a
            // second heartbeat beside, or after, the later one: it ends here
            // instead, before any model call, and leaves the Agent to that claim.
            const startedLate = await claimedSince(runs, run.id);
            if (startedLate) {
                await runs.markFailed(run.id, LATER_CLAIM_SKIP_MESSAGE);
                return {
                    status: 'skipped',
                    reason: 'later-claim',
                    agentId: agent.id,
                    runId: run.id,
                };
            }

            const claimedAt = Date.now();
            const claimed = await runs.markStarted(run.id, ctx?.run?.id ?? null);
            // Honour the CAS: markStarted returns false when the row went terminal
            // first — a user cancel, or the stuck-run sweeper reaping it. Executing
            // anyway would burn the work and then lose it, because the terminal
            // write at the end no-ops against the same guard. No behaviour change on
            // the happy path: the CAS allows queued|running, so a legitimate retry
            // re-claiming an already-running row still returns true.
            if (!claimed) {
                return { status: 'skipped', reason: 'run-already-terminal', runId: run.id };
            }
            const context: AgentRunContext = {
                runId: run.id,
                agentId: agent.id,
                userId: payload.userId,
                kind: 'heartbeat',
                // The time limit's `signal` below ends the asking only: see the note on
                // the `run` params above.
                //
                // The row's OWN admission scope, whenever it has one
                // (reviewer agent stage, slice AD). The legacy fallback
                // above claims ANY in-flight run of this agent, and a
                // payload `runId` is only checked against the agent — so
                // the row executed here can be a delegated run or a review
                // run that some other worker was meant to start. The tool
                // loop narrows tools, withholds `transitionTask`, gates a
                // review run on its brief and offers the verdict tool only
                // from the scope on the CONTEXT; leaving it off made such a
                // row run with the agent's full tool surface. An ordinary
                // row has no scope and the call is unchanged.
                ...(run.delegationScope ? { delegationScope: run.delegationScope } : {}),
            };
            const { result } = await executeWithinTimeLimit({
                runs,
                runId: run.id,
                claimedAt,
                limitSeconds: effectiveRunTimeLimitSeconds(
                    agent.maxRunDurationSeconds,
                    config.agents.getMaxRunDurationSeconds(),
                ),
                execute: (signal) => runner.execute({ ...context, signal }),
            });

            if (result.status === 'assembled') {
                await runs.markCompleted(
                    run.id,
                    `Prompt assembled for heartbeat scheduled ${payload.scheduledFor}`,
                );
            }

            const schedule = await scheduleAtRelease(agents, agent);
            const nextSlot = slotAfterRun(
                schedule.agent.heartbeatCadence,
                result,
                run.triggerKind,
                payload.scheduledFor,
            );
            const completed = result.status === 'assembled' || result.status === 'dispatched';
            const cancelled = result.status === 'cancelled';
            const uncounted = UNCOUNTED_HEARTBEAT_RESULTS.has(result.status);
            const reclaimed = await claimedAgain(runs, run.id);
            if (!reclaimed) {
                let pausedByFailures = false;
                if (cancelled) {
                    // A user cancel is not an agent failure. Without this arm the
                    // widened status union still compiles and silently falls into
                    // incrementErrorCount below, counting every cancel toward
                    // `pauseAfterFailures` until the agent auto-pauses. Mirrors the
                    // pre-execute cancelled path above.
                    await agents.releaseAfterRun(agent.id, nextSlot, 'cancelled');
                } else if (completed) {
                    await agents.releaseAfterRun(agent.id, nextSlot, 'completed');
                } else if (uncounted) {
                    await agents.releaseAfterUncountedRun(agent.id, nextSlot, result.status);
                } else {
                    const failure = await agents.incrementErrorCount(agent.id, nextSlot);
                    pausedByFailures = failure.paused;
                }
                if (!pausedByFailures && scheduleLost(schedule.agent.heartbeatCadence, nextSlot)) {
                    await pauseForLostSchedule(appContext, schedule.agent, run.id);
                }
            }

            return {
                status: completed ? 'completed' : result.status,
                agentId: agent.id,
                runId: run.id,
                nextHeartbeatAt: nextSlot?.toISOString() ?? null,
            };
        } finally {
            await appContext.close();
        }
    },
});
