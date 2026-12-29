import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { config } from '../config';
import {
    AgentRunRepository,
    type PassedOverRuns,
    type WaitingRunsAccount,
} from '../database/repositories/agent-run.repository';
import type { AgentRun } from '../entities/agent-run.entity';
import {
    AGENT_CHAT_REPLY_DISPATCHER,
    AGENT_TASK_EXECUTE_DISPATCHER,
    JOB_RUNTIME_NOT_CONFIGURED_REASON,
    type AgentChatReplyDispatcher,
    type AgentTaskExecuteDispatcher,
} from '../tasks-domain/task-dispatcher';
import { AGENT_RESUME_PROMOTION_BUDGET } from '@ever-works/contracts';
import { RUN_AGENT_BRAKE, type RunAgentBrake } from './run-agent-brake';
import { RUN_CREDITS_PRECHECK, type RunCreditsPrecheck } from './run-credits-precheck';
import {
    KILL_SWITCH_ACTIVE_ERROR_NAME,
    RUN_KILL_SWITCH,
    type RunKillSwitch,
} from './run-kill-switch';
import { RUN_PLAN_LIMITS, type RunPlanLimits } from './run-plan-limits';
import { RUN_WORK_PAUSE, type RunWorkPause } from './run-work-pause';
import {
    composeRunAdmission,
    DEFAULT_RUN_ADMISSION_CHAIN,
    QUEUED_REASON_AGENT_PAUSED,
    QUEUED_REASON_APP_CHANGES_PAUSED,
    QUEUED_REASON_CONCURRENCY,
    QUEUED_REASON_INSUFFICIENT_CREDITS,
    QUEUED_REASON_KILL_SWITCH,
    QUEUED_REASON_WORK_BUDGET,
    QUEUED_REASON_WORK_PAUSED,
    type RunAdmissionMiddleware,
} from './run-admission-chain';

/**
 * Stable machine token stamped into `agent_runs.queuedReason` when the
 * gate parks a run instead of dispatching it. The drain looks rows up by
 * this exact literal — one shared constant, never three drifting copies.
 *
 * Judgment layer G15 — the literal now LIVES in `run-admission-chain.ts`
 * (the middlewares stamp it) and is re-exported here so every existing
 * importer of `run-dispatch-gate.service` keeps working unchanged.
 */
export { QUEUED_REASON_CONCURRENCY };

/**
 * Pricing Wave 9 M2 — stamped when the soft credits precheck parks a run
 * (credit-limited plan + exhausted balance, `CREDITS_ENFORCEMENT=on`).
 * Deliberately NOT drained by {@link RunDispatchGateService.drainForWork}
 * (that promotes concurrency-parked rows only): a credits-parked run
 * waits for a top-up, not for capacity. New credits release it through
 * {@link RunDispatchGateService.promoteParkedForCredits}.
 */
export { QUEUED_REASON_INSUFFICIENT_CREDITS };

/**
 * Panic controls (EW-778) — stamped when the GLOBAL STOP FLAG parks a
 * run. Drained by {@link RunDispatchGateService.promoteParked} once the
 * flag is cleared (the api-side clear route calls it), and exempt from
 * the stuck-run sweeper for as long as the flag is set.
 */
export { QUEUED_REASON_KILL_SWITCH };

/**
 * AW-23 — stamped when the AGENT BRAKE parks a run because its Agent is
 * paused. Drained by {@link RunDispatchGateService.promoteParkedForAgent}
 * on Resume, and exempt from the stuck-run sweeper for as long as the
 * agent stays paused: work held by a pause is waiting for a person.
 */
export { QUEUED_REASON_AGENT_PAUSED };

/**
 * Work pause — stamped when the WORK PAUSE middleware parks a run because its
 * Work is paused. Drained by {@link RunDispatchGateService.promoteParkedForWork}
 * on Resume, and exempt from the stuck-run sweeper.
 */
export { QUEUED_REASON_WORK_PAUSED };

/** Upper bound on one `promoteParked` pass, so a clear cannot stampede. */
export const PROMOTE_PARKED_MAX_PROMOTIONS = 200;

/**
 * Park reasons whose drain RELABELS a run the chain now refuses for a
 * different reason.
 *
 * All are "a stop was lifted" drains: the global stop flag was cleared,
 * an agent was resumed, or (APW-08 T49) the operator switched App changes
 * back on. In each case a run the chain still refuses —
 * because its Work is saturated, or credits ran out — must be handed to
 * the reason that will actually drain it, or it stays parked under a
 * label nothing is looking for.
 *
 * `concurrency-limit` and `insufficient-credits` are here because their
 * release goes oldest first: a run that now waits for its Agent, its Work or
 * its person's credits would otherwise be asked first every time.
 */
const RELABELLABLE_PARK_REASONS: ReadonlySet<string> = new Set<string>([
    QUEUED_REASON_KILL_SWITCH,
    QUEUED_REASON_AGENT_PAUSED,
    QUEUED_REASON_APP_CHANGES_PAUSED,
    // Work pause — a resumed Work's run that is still held elsewhere (its
    // Agent is paused, the Work is saturated) goes to that reason's drain.
    QUEUED_REASON_WORK_PAUSED,
    QUEUED_REASON_CONCURRENCY,
    QUEUED_REASON_INSUFFICIENT_CREDITS,
]);

/**
 * Park reasons that the end of any run, new credits and every sweep try again.
 * A run keeps them while the global stop flag is set: the release after the flag
 * goes Work by Work and would never find a run without a Work.
 */
const RETRIED_PARK_REASONS: ReadonlySet<string> = new Set<string>([
    QUEUED_REASON_CONCURRENCY,
    QUEUED_REASON_INSUFFICIENT_CREDITS,
]);

/**
 * Park reasons that hold one Work only. A run refused for one of these says
 * nothing about the Agent's runs in its other Works. `concurrency-limit` is
 * absent because it stands for a full Work and for a full account.
 */
const WORK_SCOPED_PARK_REASONS: ReadonlySet<string> = new Set<string>([
    QUEUED_REASON_WORK_BUDGET,
    QUEUED_REASON_WORK_PAUSED,
    QUEUED_REASON_APP_CHANGES_PAUSED,
]);

/** Which other waiting runs a refused run speaks for. */
type RefusalReach = 'this-run' | 'its-work' | 'its-user' | 'every-run';

/** Runs one release may look at without starting them; the sweep looks at the rest. */
export const AGENT_RELEASE_MAX_REFUSALS = 25;

/** Runs that new credits start at once; the end of a run and the sweep start the rest. */
export const CREDITS_PROMOTION_BUDGET = 25;

/** Written on a held run whose Task was deleted while it waited. */
export const HELD_RUN_TASK_DELETED_NOTE = 'The Task of this run was deleted while it waited.';

export interface RunDispatchAdmitInput {
    userId: string;
    workId?: string | null;
    organizationId?: string | null;
    /**
     * AW-23 — the Agent this run belongs to, so the brake middleware can
     * see it and a paused agent's work parks instead of running.
     * Optional: every pre-existing caller compiles unchanged, and a run
     * without an agent simply skips the brake.
     */
    agentId?: string | null;
}

export interface RunDispatchAdmitResult {
    admitted: boolean;
    /**
     * Set only when `admitted === false`: `concurrency-limit`,
     * `insufficient-credits`, `kill-switch` (EW-778), or `agent-paused`
     * (AW-23).
     */
    queuedReason?: string;
}

export interface RunDispatchDrainResult {
    dispatched: boolean;
    runId?: string;
    reason?: 'no-candidate' | 'over-limit' | 'claim-lost' | 'no-dispatcher' | 'dispatch-failed';
}

/** What one promotion attempt did, with what only the gate itself needs to know. */
interface PromotionOutcome extends RunDispatchDrainResult {
    /** The park reason the run was refused with, when it was. */
    refusedAs?: string;
    /** True when the run now carries `refusedAs` as its own reason. */
    relabelled?: boolean;
}

/** The runs one release goes through, oldest first. */
interface WaitingRuns {
    readonly queuedReason: string;
    /** Whom the release is for, as the log says it. */
    readonly subject: string;
    readonly findNext: (passedOver: PassedOverRuns) => Promise<AgentRun | null>;
}

interface ReleasedRuns {
    readonly runIds: string[];
    budgetExhausted: boolean;
    /** True when at least one run was asked and could not start. */
    refused: boolean;
}

function toDrainResult(outcome: PromotionOutcome): RunDispatchDrainResult {
    const result: RunDispatchDrainResult = { dispatched: outcome.dispatched };
    if (outcome.runId) result.runId = outcome.runId;
    if (outcome.reason) result.reason = outcome.reason;
    return result;
}

/** Outcome of one {@link RunDispatchGateService.promoteParked} pass. */
export interface RunDispatchPromoteResult {
    /** Runs handed to a runtime. */
    promoted: number;
    /** Distinct Works that had at least one parked run. */
    works: number;
    /** True when the promotion budget ran out with candidates left. */
    budgetExhausted: boolean;
}

/**
 * Persist-the-run half of an admission. Runs INSIDE the advisory lock
 * (Postgres) so the valve's count and the row that consumes a slot are
 * one critical section instead of a check-then-insert race.
 *
 * Contract: exactly one call per `admit()` that supplies it, and it must
 * be the thing that creates the `agent_runs` row (parked or not).
 */
export type RunDispatchReserve = (admission: RunDispatchAdmitResult) => Promise<void>;

/**
 * The scope a burst is serialized on. Narrowest-wins: a Work when the
 * run has one (that is the valve that actually saturates, and it keeps
 * two Works in one org from serializing against each other), else the
 * org, else the user.
 *
 * Consequence, stated plainly: with a Work-scoped lock the per-ORG valve
 * is still check-then-insert across different Works of the same org. It
 * is a safety valve with a burst-width tolerance, not a quota — and
 * locking every dispatch in an org behind one key would be a far worse
 * trade.
 */
export function runAdmissionLockScope(input: RunDispatchAdmitInput): string {
    if (input.workId) return `work:${input.workId}`;
    if (input.organizationId) return `org:${input.organizationId}`;
    return `user:${input.userId}`;
}

/**
 * Run orchestration (Wave 4 M2) — the single concurrency choke point for
 * agent-run dispatch.
 *
 * `admit()` counts in-flight runs (`running` + dispatched-`queued`) per
 * Work and per org/user against CONFIGURABLE safety valves
 * (`AGENT_MAX_CONCURRENT_RUNS_PER_WORK`, default 10;
 * `AGENT_MAX_CONCURRENT_RUNS_PER_ORG`, default 25; `<= 0` disables the
 * valve). These are operator knobs, never product limits. A per-Work
 * override column (`works.maxConcurrentAgentRuns`, works.yml v2) is the
 * documented next step — it will slot in ahead of the env default inside
 * `resolveWorkLimit()` without touching any caller.
 *
 * Over-limit dispatch paths create the run anyway (`status='queued'`,
 * `queuedReason='concurrency-limit'`) and skip the job-runtime enqueue.
 * `drainForWork()` promotes the OLDEST parked run for a Work — called on
 * terminal transitions (worker terminal writes, user cancel) and from the
 * stuck-run sweeper as the safety net.
 *
 * Races: pass a `reserve` callback to `admit()` and the count + the
 * caller's row insert become ONE critical section, serialized per
 * admission scope by `pg_advisory_xact_lock` when the driver is Postgres
 * (`AgentRunRepository.withAdmissionLock`). On sqlite — the entire e2e
 * stack — advisory locks do not exist, so that degrades to a documented
 * no-op and a parallel burst can still transiently exceed a valve by the
 * burst width. Acceptable for a safety valve; the CAS claim in
 * `claimQueuedForDispatch` remains the correctness floor either way — it
 * is what prevents the harmful race, two drains double-dispatching one
 * run.
 *
 * EVERY path that enqueues an AgentRun goes through `admit()`: the task
 * fan-out and board/batch run (`TaskTransitionService.dispatchAgentRun`),
 * resume (`RunSteeringService`), agent-mention chat replies
 * (`TaskChatService`), the heartbeat cron + run-now
 * (`AgentScheduleDispatcherService`) and `POST /agents/:id/assign-task`.
 * The DOCUMENTED bypasses, which must stay bypassed, are:
 *   - this service's own `drainForWork` (it IS the gate, and re-admits);
 *   - the worker-side `createQueued` fallbacks in `@ever-works/tasks`
 *     trigger tasks — the job runtime has already accepted that job, so
 *     the row is bookkeeping for work in flight, not a new admission;
 *   - `TerminalSessionLauncher` — attaches a shell to an ALREADY-admitted
 *     live run; it enqueues no AgentRun.
 *
 * Judgment layer G15 — the pre-run decision itself is no longer an
 * imperative ladder inside `evaluate()`. It is a COMPOSED chain of
 * admission middlewares (`run-admission-chain.ts`): Work valve, then
 * org/user valve, then the ship-dark credits precheck. Behaviour is
 * byte-identical to the ladder it replaced; what changed is that a new
 * pre-run policy is now a new middleware in a list instead of another
 * branch in a growing method.
 */
@Injectable()
export class RunDispatchGateService {
    private readonly logger = new Logger(RunDispatchGateService.name);

    /**
     * The composed pre-run chain. A field, not a ctor param: the
     * middleware list is code-level policy, not an injectable, so the
     * gate's constructor arity (which unit specs construct positionally)
     * stays exactly as it was. Subclasses / tests that need a different
     * order call {@link withAdmissionChain}.
     */
    private admissionChain = composeRunAdmission(DEFAULT_RUN_ADMISSION_CHAIN);

    /**
     * Swap the pre-run chain. Exists so a test — or a future install
     * that adds, say, a maintenance-window middleware — can compose a
     * different order without reaching into `evaluate()`.
     */
    withAdmissionChain(chain: readonly RunAdmissionMiddleware[]): this {
        this.admissionChain = composeRunAdmission(chain);
        return this;
    }

    constructor(
        private readonly runs: AgentRunRepository,
        // Bound by the api-side @Global() TasksModule; absent in unit
        // tests and installs without a job runtime — admit() still
        // works, drain reports `no-dispatcher`.
        @Optional()
        @Inject(AGENT_TASK_EXECUTE_DISPATCHER)
        private readonly dispatcher?: AgentTaskExecuteDispatcher,
        // Pricing Wave 9 M2 — soft credits precheck. Bound (to
        // RunCostSettlementService) by the api-side @Global()
        // SubscriptionsModule; absent in unit tests and credit-less
        // installs. Appended LAST + @Optional() per the positional-spec
        // arity rule.
        @Optional()
        @Inject(RUN_CREDITS_PRECHECK)
        private readonly creditsPrecheck?: RunCreditsPrecheck,
        // Chat-triggered runs are now gated too, so the drain must be
        // able to put one back on the path it came from. Same @Optional()
        // + appended-LAST posture as every other seam here (the
        // positional-spec arity rule): unit tests and chat-less installs
        // simply report `no-dispatcher` for a parked chat run.
        @Optional()
        @Inject(AGENT_CHAT_REPLY_DISPATCHER)
        private readonly chatDispatcher?: AgentChatReplyDispatcher,
        // H2 — the per-user PLAN concurrency ceiling. Bound (to
        // PlanRunLimitsService) by the api-side @Global()
        // SubscriptionsModule; absent in unit tests and installs without
        // the subscriptions stack, where the plan valve simply never runs.
        // Same @Optional() + appended-LAST posture as every other seam
        // here (the positional-spec arity rule).
        @Optional()
        @Inject(RUN_PLAN_LIMITS)
        private readonly planLimits?: RunPlanLimits,
        // Panic controls (EW-778) — the GLOBAL STOP FLAG. Bound (to
        // FleetKillSwitchService) by the api-side @Global() AgentsModule;
        // absent in unit tests and fleet-less installs, where the
        // kill-switch middleware simply passes every run through. Same
        // @Optional() + appended-LAST posture as every seam above.
        @Optional()
        @Inject(RUN_KILL_SWITCH)
        private readonly killSwitch?: RunKillSwitch,
        // AW-23 — the per-AGENT brake. Bound (to AgentBrakeService) by
        // the agent-side AgentsModule; absent in unit tests and trimmed
        // installs, where the brake middleware simply passes every run
        // through. Same @Optional() + appended-LAST posture as every seam
        // above (the positional-spec arity rule).
        @Optional()
        @Inject(RUN_AGENT_BRAKE)
        private readonly agentBrake?: RunAgentBrake,
        // Work pause — the per-WORK pause. Bound (to WorkPauseBrakeService)
        // by the agent-side AgentsModule; absent in unit tests and trimmed
        // installs, where the middleware passes every run through. Same
        // @Optional() + appended-LAST posture as every seam above.
        @Optional()
        @Inject(RUN_WORK_PAUSE)
        private readonly workPause?: RunWorkPause,
    ) {}

    /** Env default today; per-Work override column when it lands. */
    private resolveWorkLimit(): number {
        return config.agents.getMaxConcurrentRunsPerWork();
    }

    private resolveOrgLimit(): number {
        return config.agents.getMaxConcurrentRunsPerOrg();
    }

    /**
     * Decide whether a new run may be handed to the job runtime NOW.
     * Never throws on its own account — callers treat a thrown counting
     * failure as fail-open (a broken safety valve must not stop work).
     *
     * `reserve` (optional) turns the call into a critical section: the
     * count AND the caller's `agent_runs` insert run under one
     * `pg_advisory_xact_lock` on Postgres, closing the check-then-insert
     * window that let a parallel burst walk past the valve. On every
     * other driver the lock is a documented no-op (see
     * {@link AgentRunRepository.withAdmissionLock}). When `reserve` is
     * supplied it is called EXACTLY ONCE — including on the fail-open
     * path, so a broken valve still produces a run — and errors it
     * raises propagate to the caller unchanged.
     *
     * Callers that only need the verdict (the drain, admission probes)
     * omit `reserve` and get the pre-existing behaviour byte for byte.
     */
    async admit(
        input: RunDispatchAdmitInput,
        reserve?: RunDispatchReserve,
    ): Promise<RunDispatchAdmitResult> {
        if (!reserve) return this.evaluate(input);
        // `withAdmissionLock` is optional on the repository so hand-built
        // stubs in unit tests (and any partial mock) keep working — they
        // simply run unlocked, which is what sqlite does anyway.
        const run = async (): Promise<RunDispatchAdmitResult> => {
            let admission: RunDispatchAdmitResult;
            try {
                admission = await this.evaluate(input);
            } catch (err) {
                // Fail-open: a broken counting query must never stop
                // legitimate dispatch. The caller still gets its row.
                this.logger.warn(`Dispatch gate: admission evaluation failed (fail-open): ${err}`);
                admission = { admitted: true };
            }
            await reserve(admission);
            return admission;
        };
        return typeof this.runs.withAdmissionLock === 'function'
            ? this.runs.withAdmissionLock(runAdmissionLockScope(input), run)
            : run();
    }

    /**
     * Run the composed pre-run chain. Every policy — the Work valve, the
     * org/user valve, the ship-dark credits precheck — is a middleware
     * in `DEFAULT_RUN_ADMISSION_CHAIN`; this method only supplies the
     * context they read (counters, limit thunks, logger, precheck).
     */
    private async evaluate(input: RunDispatchAdmitInput): Promise<RunDispatchAdmitResult> {
        return this.admissionChain({
            input,
            counters: this.runs,
            logger: this.logger,
            resolveWorkLimit: () => this.resolveWorkLimit(),
            resolveOrgLimit: () => this.resolveOrgLimit(),
            isCreditsEnforcementEnabled: () => config.billing.credits.isEnforcementEnabled(),
            isPlanConcurrencyEnabled: () => config.agents.isPlanConcurrencyEnforcementEnabled(),
            ...(this.creditsPrecheck ? { creditsPrecheck: this.creditsPrecheck } : {}),
            ...(this.planLimits ? { planLimits: this.planLimits } : {}),
            ...(this.killSwitch ? { killSwitch: this.killSwitch } : {}),
            ...(this.agentBrake ? { agentBrake: this.agentBrake } : {}),
            ...(this.workPause ? { workPause: this.workPause } : {}),
        });
    }

    /**
     * Promote the oldest parked run for a Work, if capacity allows. One
     * promotion per call on purpose: every terminal transition frees at
     * most one slot, and the next terminal (or the sweeper net) drains
     * the next row. Best-effort by contract — every failure is logged
     * and reported in the result, never thrown, so a drain hiccup can
     * never fail the terminal transition that hosts it.
     *
     * `queuedReason` selects WHICH parked rows are candidates. The
     * default — and what every terminal-transition caller passes — is
     * `concurrency-limit`. {@link promoteParked} passes `kill-switch`
     * (EW-778) after the global stop flag is cleared, so a clear resumes
     * parked work through this SAME claim / enqueue / stamp / rollback
     * path rather than a second drain implementation.
     *
     * A `kill-switch`-parked run the chain now refuses for a DIFFERENT
     * reason (the Work is saturated, credits ran out) is RELABELLED to
     * that reason, so the ordinary terminal-transition drain (or the
     * credits top-up) picks it up later. Without that it would stay
     * parked with a reason nothing drains once the flag is off.
     */
    async drainForWork(
        workId: string,
        queuedReason: string = QUEUED_REASON_CONCURRENCY,
    ): Promise<RunDispatchDrainResult> {
        try {
            const candidate = await this.oldestWithATask(workId, queuedReason);
            if (!candidate) return { dispatched: false, reason: 'no-candidate' };
            const outcome = await this.promoteCandidate(candidate, queuedReason, `Work ${workId}`);
            return toDrainResult(outcome);
        } catch (err) {
            this.logger.warn(`Dispatch gate: drainForWork(${workId}) failed: ${err}`);
            return { dispatched: false, reason: 'dispatch-failed' };
        }
    }

    /**
     * AW-23 — release work held because an Agent was paused, oldest
     * first, up to `budget` runs, and report how many actually went out
     * so a Resume can say "3 held runs released" instead of hoping.
     *
     * Keyed on the AGENT, not on a Work: a chat reply held for a paused
     * agent may carry no Work at all, and the Work-keyed drain would
     * never see it. Everything after the candidate lookup is the SAME
     * claim-CAS / dispatch / rollback path {@link drainForWork} uses —
     * stated once in {@link promoteCandidate} — so held work is released
     * through the machinery that already works rather than a second
     * implementation of it.
     *
     * One run that can't start does not hold the others: a run refused for
     * its Work (spent budget, paused, full) gets that reason and the next
     * one is tried. A run refused for the person it belongs to (no credits,
     * no free place) holds that person's runs only: a shared Agent also has
     * runs of other people. Only a refusal that every run of the Agent would
     * get ends the release: the Agent is paused again or everything is
     * stopped.
     *
     * Best-effort by contract and never throws: a resume must succeed
     * even if the drain hiccups. Runs left behind stay parked and the next
     * sweep ({@link promoteParkedForRunningAgents}) picks them up.
     */
    async promoteParkedForAgent(
        agentId: string,
        budget: number = AGENT_RESUME_PROMOTION_BUDGET,
    ): Promise<RunDispatchPromoteResult> {
        const max = Math.max(0, Math.trunc(budget));
        const result: RunDispatchPromoteResult = { promoted: 0, works: 0, budgetExhausted: false };
        if (!agentId || max === 0) return result;
        if (typeof this.runs.findOldestQueuedForAgent !== 'function') return result;
        try {
            const released = await this.startOldestFirst(
                {
                    queuedReason: QUEUED_REASON_AGENT_PAUSED,
                    subject: `Agent ${agentId}`,
                    findNext: (passedOver) =>
                        this.runs.findOldestQueuedForAgent(
                            agentId,
                            QUEUED_REASON_AGENT_PAUSED,
                            passedOver,
                        ),
                },
                max,
            );
            result.promoted = released.runIds.length;
            result.budgetExhausted = released.budgetExhausted;
            this.logger.log(
                `Dispatch gate: released ${result.promoted} run(s) held for agent ${agentId}.`,
            );
        } catch (err) {
            this.logger.warn(`Dispatch gate: promoteParkedForAgent(${agentId}) failed: ${err}`);
        }
        return result;
    }

    /**
     * Start the next run that waits for a place of this account, whatever Work
     * it is for. The limit of an account parks runs in Works where nothing runs,
     * and {@link drainForWork} finds none of those. One start for each call, like
     * there: the end of a run frees one place.
     *
     * Best-effort by contract and never throws.
     */
    async drainForAccount(
        account: WaitingRunsAccount,
        queuedReason: string = QUEUED_REASON_CONCURRENCY,
    ): Promise<RunDispatchDrainResult> {
        if (typeof this.runs.findOldestQueuedForAccount !== 'function') {
            return { dispatched: false, reason: 'no-candidate' };
        }
        try {
            const released = await this.releaseForAccount(account, queuedReason, 1);
            const runId = released.runIds[0];
            if (runId) return { dispatched: true, runId };
            const reason = released.refused ? 'over-limit' : 'no-candidate';
            return { dispatched: false, reason };
        } catch (err) {
            this.logger.warn(`Dispatch gate: drainForAccount failed: ${err}`);
            return { dispatched: false, reason: 'dispatch-failed' };
        }
    }

    /**
     * Start the runs of a person that wait for credits, oldest first, now that
     * the person has some. It ends at the first run the credits don't cover.
     *
     * Best-effort by contract and never throws.
     */
    async promoteParkedForCredits(
        userId: string,
        budget: number = CREDITS_PROMOTION_BUDGET,
    ): Promise<RunDispatchPromoteResult> {
        return this.promoteForAccounts(
            QUEUED_REASON_INSUFFICIENT_CREDITS,
            async () => [{ userId }],
            budget,
        );
    }

    /**
     * Start what can start of the runs that wait for a free place or for
     * credits, for every account. The sweeper calls it on each tick, for the
     * ends of runs and the credits that no event told about.
     *
     * Best-effort, bounded in total and never throws.
     */
    async promoteParkedForAllAccounts(
        maxPromotions: number = PROMOTE_PARKED_MAX_PROMOTIONS,
    ): Promise<RunDispatchPromoteResult> {
        const places = await this.promoteForAccounts(
            QUEUED_REASON_CONCURRENCY,
            (limit) => this.runs.findAccountsWithQueuedRuns(QUEUED_REASON_CONCURRENCY, limit),
            maxPromotions,
        );
        const credits = await this.promoteForAccounts(
            QUEUED_REASON_INSUFFICIENT_CREDITS,
            (limit) => this.findPeopleWaitingForCredits(limit),
            maxPromotions - places.promoted,
        );
        return {
            promoted: places.promoted + credits.promoted,
            works: 0,
            budgetExhausted: places.budgetExhausted || credits.budgetExhausted,
        };
    }

    private async findPeopleWaitingForCredits(limit: number): Promise<WaitingRunsAccount[]> {
        const userIds = await this.runs.findUserIdsWithQueuedRuns(
            QUEUED_REASON_INSUFFICIENT_CREDITS,
            limit,
        );
        return userIds.map((userId) => ({ userId }));
    }

    private async promoteForAccounts(
        queuedReason: string,
        findAccounts: (limit: number) => Promise<WaitingRunsAccount[]>,
        maxPromotions: number,
    ): Promise<RunDispatchPromoteResult> {
        const budget = Math.max(0, Math.trunc(maxPromotions));
        const result: RunDispatchPromoteResult = { promoted: 0, works: 0, budgetExhausted: false };
        if (budget === 0) return result;
        if (typeof this.runs.findOldestQueuedForAccount !== 'function') return result;
        try {
            for (const account of await findAccounts(budget)) {
                const left = budget - result.promoted;
                if (left <= 0) {
                    result.budgetExhausted = true;
                    break;
                }
                const released = await this.releaseForAccount(account, queuedReason, left);
                result.promoted += released.runIds.length;
                if (released.budgetExhausted) result.budgetExhausted = true;
            }
        } catch (err) {
            this.logger.warn(`Dispatch gate: releasing '${queuedReason}' runs failed: ${err}`);
        }
        return result;
    }

    private async releaseForAccount(
        account: WaitingRunsAccount,
        queuedReason: string,
        max: number,
    ): Promise<ReleasedRuns> {
        return this.startOldestFirst(
            {
                queuedReason,
                subject: `account ${Object.values(account).join()}`,
                findNext: (passedOver) =>
                    this.runs.findOldestQueuedForAccount(account, queuedReason, passedOver),
            },
            max,
        );
    }

    /**
     * Start waiting runs oldest first, up to `max`, passing over the ones that
     * can't start and those that would be refused for the same thing.
     */
    private async startOldestFirst(waiting: WaitingRuns, max: number): Promise<ReleasedRuns> {
        const { queuedReason, subject } = waiting;
        const released: ReleasedRuns = { runIds: [], budgetExhausted: false, refused: false };
        const passedOver: Required<{ [K in keyof PassedOverRuns]: string[] }> = {
            runIds: [],
            workIds: [],
            userIds: [],
        };
        while (passedOver.runIds.length < AGENT_RELEASE_MAX_REFUSALS) {
            if (released.runIds.length >= max) {
                released.budgetExhausted = true;
                break;
            }
            const candidate = await waiting.findNext(passedOver);
            if (!candidate || passedOver.runIds.includes(candidate.id)) break;
            if (await this.endIfTaskDeleted(candidate, queuedReason)) {
                passedOver.runIds.push(candidate.id);
                continue;
            }
            const outcome = await this.promoteCandidate(candidate, queuedReason, subject);
            if (outcome.dispatched) {
                released.runIds.push(candidate.id);
                continue;
            }
            released.refused = true;
            const reach = await this.whatARefusalHolds(outcome, candidate, queuedReason);
            if (reach === 'every-run') break;
            passedOver.runIds.push(candidate.id);
            if (reach === 'its-user') passedOver.userIds.push(candidate.userId);
            const keptItsReason = !outcome.relabelled;
            const isWorkHeld = reach === 'its-work' && keptItsReason;
            if (isWorkHeld && candidate.workId) passedOver.workIds.push(candidate.workId);
        }
        return released;
    }

    /** The Work's oldest waiting run whose Task still exists; the ones without are ended. */
    private async oldestWithATask(workId: string, queuedReason: string): Promise<AgentRun | null> {
        for (let ended = 0; ended < AGENT_RELEASE_MAX_REFUSALS; ended += 1) {
            const candidate = await this.runs.findOldestQueuedForConcurrency(workId, queuedReason);
            if (!candidate) return null;
            const isGone = await this.endIfTaskDeleted(candidate, queuedReason);
            if (!isGone) return candidate;
        }
        return null;
    }

    /**
     * Which of the other waiting runs would be refused as well, now that this
     * one did not start, so the release does not ask for those.
     */
    private async whatARefusalHolds(
        outcome: PromotionOutcome,
        candidate: AgentRun,
        queuedReason: string,
    ): Promise<RefusalReach> {
        // The job runtime refused the run and the run is now failed: trying
        // the next one would fail them all.
        if (outcome.reason === 'dispatch-failed') return 'every-run';
        if (!outcome.refusedAs) return 'this-run';
        if (WORK_SCOPED_PARK_REASONS.has(outcome.refusedAs)) return 'its-work';
        if (outcome.refusedAs === QUEUED_REASON_INSUFFICIENT_CREDITS) return 'its-user';
        const isOneAgentPaused = outcome.refusedAs === QUEUED_REASON_AGENT_PAUSED;
        if (isOneAgentPaused && queuedReason !== QUEUED_REASON_AGENT_PAUSED) return 'this-run';
        if (outcome.refusedAs !== QUEUED_REASON_CONCURRENCY) return 'every-run';
        const isWorkFull = await this.isWorkFull(candidate.workId);
        if (isWorkFull) return 'its-work';
        return 'its-user';
    }

    /** Whether the Work itself, and not the account, has no free place. */
    private async isWorkFull(workId?: string | null): Promise<boolean> {
        const limit = this.resolveWorkLimit();
        if (!workId || limit <= 0) return false;
        const inFlight = await this.runs.countInFlightForWork(workId);
        return inFlight >= limit;
    }

    /**
     * End a held run whose Task was deleted while it waited. Starting it
     * would spend credits on a Task nobody can open.
     */
    private async endIfTaskDeleted(candidate: AgentRun, queuedReason: string): Promise<boolean> {
        if (!candidate.taskId) return false;
        if (typeof this.runs.isTaskDeleted !== 'function') return false;
        const isDeleted = await this.runs.isTaskDeleted(candidate.taskId);
        if (!isDeleted) return false;
        await this.runs.cancelParked(candidate.id, queuedReason, HELD_RUN_TASK_DELETED_NOTE);
        this.logger.log(
            `Dispatch gate: held run ${candidate.id} ended, its task ${candidate.taskId} is deleted.`,
        );
        return true;
    }

    /**
     * Release the runs that are still held for Agents that run again: a
     * Resume starts a bounded number, and a full account or empty credits
     * can end it early. Called by the stuck-run sweeper on every tick, the
     * Agent with the oldest held run first, bounded per Agent and in total.
     *
     * Best-effort by contract and never throws.
     */
    async promoteParkedForRunningAgents(
        maxPromotions: number = PROMOTE_PARKED_MAX_PROMOTIONS,
    ): Promise<RunDispatchPromoteResult> {
        const budget = Math.max(0, Math.trunc(maxPromotions));
        const result: RunDispatchPromoteResult = { promoted: 0, works: 0, budgetExhausted: false };
        if (budget === 0) return result;
        if (typeof this.runs.findRunningAgentIdsWithHeldRuns !== 'function') return result;
        try {
            const agentIds = await this.runs.findRunningAgentIdsWithHeldRuns(
                QUEUED_REASON_AGENT_PAUSED,
                budget,
            );
            for (const agentId of agentIds) {
                const left = budget - result.promoted;
                if (left <= 0) {
                    result.budgetExhausted = true;
                    break;
                }
                const group = Math.min(AGENT_RESUME_PROMOTION_BUDGET, left);
                const released = await this.promoteParkedForAgent(agentId, group);
                result.promoted += released.promoted;
            }
        } catch (err) {
            this.logger.warn(`Dispatch gate: promoteParkedForRunningAgents failed: ${err}`);
        }
        return result;
    }

    /**
     * Work pause — release the runs held because a Work was paused, oldest
     * first, up to `budget` runs, and report how many went out so a Resume
     * can say so. The same Work-keyed drain every other release uses
     * ({@link drainForWork}), one promotion per call, until the Work runs dry
     * or refuses (a run whose Agent is still paused is relabelled
     * `agent-paused` by the re-admission and waits for that Resume instead).
     *
     * Best-effort by contract and never throws: a Resume must succeed even if
     * the drain hiccups. Runs left behind stay parked and the sweeper's tick
     * ({@link promoteParked} with `work-paused`) picks them up.
     */
    async promoteParkedForWork(
        workId: string,
        budget: number = PROMOTE_PARKED_MAX_PROMOTIONS,
    ): Promise<RunDispatchPromoteResult> {
        const max = Math.max(0, Math.trunc(budget));
        const result: RunDispatchPromoteResult = { promoted: 0, works: 0, budgetExhausted: false };
        if (!workId || max === 0) return result;
        result.works = 1;
        try {
            for (;;) {
                if (result.promoted >= max) {
                    result.budgetExhausted = true;
                    break;
                }
                const drained = await this.drainForWork(workId, QUEUED_REASON_WORK_PAUSED);
                if (!drained.dispatched) break;
                result.promoted += 1;
            }
            this.logger.log(
                `Dispatch gate: released ${result.promoted} run(s) held for paused Work ${workId}.`,
            );
        } catch (err) {
            this.logger.warn(`Dispatch gate: promoteParkedForWork(${workId}) failed: ${err}`);
        }
        return result;
    }

    /**
     * The shared body of every promotion: re-admit, claim (CAS), dispatch
     * on the path the run came in on, stamp the runtime handle, and roll
     * back the way the fan-out path does.
     *
     * Extracted from {@link drainForWork} so the Work-keyed drain and the
     * Agent-keyed resume drain cannot drift apart — the claim CAS is the
     * correctness floor for BOTH, and two copies of it is exactly how a
     * run gets double-dispatched.
     */
    private async promoteCandidate(
        candidate: AgentRun,
        queuedReason: string,
        subject: string,
    ): Promise<PromotionOutcome> {
        try {
            if (!candidate.taskId) {
                // Every parking path is Task-keyed (task fan-out, board
                // run, resume, chat reply); a parked run without a Task
                // cannot be re-dispatched through either runtime path.
                // Surface loudly.
                this.logger.warn(
                    `Dispatch gate: parked run ${candidate.id} has no taskId — cannot drain.`,
                );
                return { dispatched: false, reason: 'no-candidate' };
            }
            // A chat-triggered run must go back out as `agent-chat-reply`
            // with its triggering message, NOT as `agent-task-execute` —
            // re-dispatching it on the task path would drop the message
            // the agent is supposed to be replying to.
            const viaChat = candidate.triggerKind === 'chat' && Boolean(candidate.chatMessageId);

            const admission = await this.admit({
                userId: candidate.userId,
                workId: candidate.workId ?? null,
                organizationId: candidate.organizationId ?? null,
                // AW-23 — a run whose Agent has been paused since it was
                // parked must not be released by ANY drain. Passing the
                // agent is what lets the brake re-park it below.
                agentId: candidate.agentId ?? null,
            });
            if (!admission.admitted) {
                const relabelled = await this.relabelRefused(
                    candidate,
                    queuedReason,
                    admission.queuedReason,
                );
                return {
                    dispatched: false,
                    reason: 'over-limit',
                    refusedAs: admission.queuedReason ?? queuedReason,
                    relabelled,
                };
            }

            if (viaChat ? !this.chatDispatcher : !this.dispatcher) {
                // Nothing to dispatch through — leave the row parked (it
                // was never claimed) and tell the caller why.
                return { dispatched: false, reason: 'no-dispatcher' };
            }

            const claimed = await this.runs.claimQueuedForDispatch(candidate.id, queuedReason);
            if (!claimed) return { dispatched: false, reason: 'claim-lost' };

            try {
                // Unique per parked row — the original generation-based
                // key is unknowable here, and this run was never handed
                // to the runtime, so a run-scoped key both dedups a
                // double drain at the runner AND cannot collide with the
                // fan-out key of the run that was admitted immediately.
                const dedupKey = `${candidate.taskId}:${candidate.agentId}:drain:${candidate.id}`;
                const handle = viaChat
                    ? await this.chatDispatcher!.enqueue({
                          agentId: candidate.agentId,
                          userId: candidate.userId,
                          taskId: candidate.taskId,
                          triggeringMessageId: candidate.chatMessageId!,
                          dedupKey,
                          runId: candidate.id,
                      })
                    : await this.dispatcher!.enqueue({
                          agentId: candidate.agentId,
                          userId: candidate.userId,
                          taskId: candidate.taskId,
                          dedupKey,
                          runId: candidate.id,
                          // Scope carriers (self-build slice Q), same as the
                          // fan-out and resume paths: a parked run drained
                          // here may be a resumed FLEET run, and the fleet
                          // router resolves the tenant's job runtime from
                          // `tenantId` — absent, it is the instance default.
                          tenantId: candidate.tenantId ?? null,
                          organizationId: candidate.organizationId ?? null,
                      });
                if (handle?.runId) {
                    try {
                        await this.runs.setTriggerRunId(candidate.id, handle.runId);
                    } catch (stampErr) {
                        this.logger.warn(
                            `Dispatch gate: failed to stamp triggerRunId on drained run ${candidate.id}: ${stampErr}`,
                        );
                    }
                }
                this.logger.log(
                    `Dispatch gate: drained run ${candidate.id} for ${subject} (task ${candidate.taskId}).`,
                );
                return { dispatched: true, runId: candidate.id };
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                if (
                    err instanceof Error &&
                    err.name === KILL_SWITCH_ACTIVE_ERROR_NAME &&
                    typeof this.runs.restoreQueuedReason === 'function'
                ) {
                    // Panic controls (EW-778) — the dispatcher (the fleet-
                    // aware wrapper, or the router under it) read the
                    // global stop flag AFTER admission passed: an operator
                    // re-threw the switch in the window between the two
                    // reads. A stop PARKS work, it never fails it — put the
                    // run back exactly where the flag left it (CAS: only a
                    // still-queued, still-unlabelled row is touched) so the
                    // next clear resumes it.
                    this.logger.warn(
                        `Dispatch gate: drain of ${candidate.id} refused by the global stop flag — re-parking: ${message}`,
                    );
                    try {
                        await this.runs.restoreQueuedReason(
                            candidate.id,
                            QUEUED_REASON_KILL_SWITCH,
                        );
                    } catch (restoreErr) {
                        this.logger.warn(
                            `Dispatch gate: failed to re-park run ${candidate.id} after the stop flag refused it: ${restoreErr}`,
                        );
                    }
                    return {
                        dispatched: false,
                        reason: 'over-limit',
                        refusedAs: QUEUED_REASON_KILL_SWITCH,
                    };
                }
                const notConfigured =
                    err instanceof Error && err.name === 'JobRuntimeNotConfiguredError';
                const reason = notConfigured
                    ? `${JOB_RUNTIME_NOT_CONFIGURED_REASON}: ${message}`
                    : `dispatch-failed: ${message}`;
                this.logger.warn(
                    `Dispatch gate: drain enqueue failed for ${candidate.id}: ${reason}`,
                );
                // Same posture as the fan-out path: a run whose enqueue
                // threw is rolled to failed (CAS queued-only, so a runtime
                // that accepted the job anyway keeps its live run).
                try {
                    await this.runs.markDispatchFailed(candidate.id, reason);
                } catch (failErr) {
                    this.logger.warn(
                        `Dispatch gate: failed to mark drained run ${candidate.id} failed: ${failErr}`,
                    );
                }
                return { dispatched: false, reason: 'dispatch-failed' };
            }
        } catch (err) {
            this.logger.warn(`Dispatch gate: promoting ${subject} failed: ${err}`);
            return { dispatched: false, reason: 'dispatch-failed' };
        }
    }

    /**
     * The stop this run waited for is lifted but something else now parks
     * it: hand it to the reason that will drain it (CAS, so a raced
     * promotion is a harmless no-op). Returns whether the run carries the
     * new reason now.
     */
    private async relabelRefused(
        candidate: AgentRun,
        queuedReason: string,
        refusedAs: string | undefined,
    ): Promise<boolean> {
        if (!refusedAs || refusedAs === queuedReason) return false;
        if (!RELABELLABLE_PARK_REASONS.has(queuedReason)) return false;
        if (typeof this.runs.relabelQueuedReason !== 'function') return false;
        const isEverythingStopped = refusedAs === QUEUED_REASON_KILL_SWITCH;
        if (isEverythingStopped && RETRIED_PARK_REASONS.has(queuedReason)) return false;
        try {
            await this.runs.relabelQueuedReason(candidate.id, queuedReason, refusedAs);
            return true;
        } catch (relabelErr) {
            this.logger.warn(
                `Dispatch gate: failed to relabel parked run ${candidate.id}: ${relabelErr}`,
            );
            return false;
        }
    }

    /**
     * Panic controls (EW-778) — promote runs parked with `queuedReason`
     * across EVERY Work that has one, oldest first per Work, until a
     * Work has no more candidates (or refuses one) or the promotion
     * budget is spent. Called by the api-side clear route after the
     * global stop flag is lifted; best-effort and bounded by contract,
     * never throws.
     *
     * Reuses {@link drainForWork} for every promotion, so the claim CAS,
     * the chat-vs-task dispatch split and the dispatch-failed rollback
     * are stated exactly once. Work-less parked runs (heartbeat runs
     * carry `workId: null`) cannot be promoted by the Work-keyed drain
     * and wait for their schedule's next tick — a documented limitation.
     */
    async promoteParked(
        queuedReason: string,
        maxPromotions: number = PROMOTE_PARKED_MAX_PROMOTIONS,
    ): Promise<RunDispatchPromoteResult> {
        const budget = Math.max(0, Math.trunc(maxPromotions));
        const result: RunDispatchPromoteResult = { promoted: 0, works: 0, budgetExhausted: false };
        if (budget === 0 || typeof this.runs.findQueuedWorkIdsByReason !== 'function') {
            return result;
        }
        try {
            const workIds = await this.runs.findQueuedWorkIdsByReason(queuedReason, budget);
            result.works = workIds.length;
            for (const workId of workIds) {
                // Per-Work loop: `drainForWork` promotes ONE run, so keep
                // asking until the Work runs dry or refuses, each answer
                // consuming budget only when a run actually went out.
                for (;;) {
                    if (result.promoted >= budget) {
                        result.budgetExhausted = true;
                        return result;
                    }
                    const drained = await this.drainForWork(workId, queuedReason);
                    if (!drained.dispatched) break;
                    result.promoted += 1;
                }
            }
            this.logger.log(
                `Dispatch gate: promoted ${result.promoted} run(s) parked as '${queuedReason}' across ${result.works} Work(s).`,
            );
        } catch (err) {
            this.logger.warn(`Dispatch gate: promoteParked('${queuedReason}') failed: ${err}`);
        }
        return result;
    }
}
