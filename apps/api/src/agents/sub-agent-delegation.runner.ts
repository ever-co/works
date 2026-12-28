import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    evaluateCollaboratorDelegation,
    refuseSubAgentDelegation,
    type SubAgentDelegationRefusalCode,
    type SubAgentDelegationRequest,
    type SubAgentDelegationResult,
} from '@ever-works/contracts';
import {
    AgentStatus,
    awaitSubAgentRun,
    type SubAgentDelegationRunner,
    type SubAgentDelegationStart,
    type SubAgentDelegationStarter,
} from '@ever-works/agent/agents';
import {
    AgentCollaboratorRepository,
    AgentRepository,
    AgentRunRepository,
    ownershipRelationScopeOf,
    ownershipScopeOf,
} from '@ever-works/agent/database';
import { TasksService, TaskTransitionService, type Task } from '@ever-works/agent/tasks-domain';

/**
 * The real sub-agent delegation runner (judgment layer G9).
 *
 * `SubAgentDelegationService` validates and narrows a request but is
 * deliberately runtime-free — it cannot start anything. This is the
 * binding that turns a validated request into an actual child agent run,
 * and it lives api-side because that is where the job-runtime dispatcher
 * is bound.
 *
 * ## Why it creates a child Task
 *
 * The platform's unit of agent work IS a Task: `AgentTaskExecuteDispatchPayload`
 * requires a `taskId`, and the whole production path — the concurrency
 * gate, the queued `AgentRun` row, run denormalization, telemetry,
 * escalation, task chat — hangs off one. A task-less dispatch would have
 * to reimplement all of that and would be invisible in the UI.
 *
 * So a delegation creates a CHILD Task (`parentTaskId` linkage already
 * exists and is cycle-checked) and dispatches it through
 * `TaskTransitionService.dispatchAgentRun`, the exact path a human-
 * assigned Task takes. The child is therefore observable, cancellable
 * and rate-limited like any other run — not a side channel.
 *
 * ## Why it waits
 *
 * `SubAgentDelegationStatus` has no "dispatched" member: a delegation
 * resolves to `completed | failed | refused | escalated`. A parent that
 * delegates wants the RESULT, so this polls the child run to a terminal
 * state, bounded by the request's budget. Exceeding the bound is
 * reported as `failed` with a distinct summary rather than pretending
 * the child succeeded.
 */
/**
 * Injection token for the sleep seam.
 *
 * A real token, NOT a bare `@Optional()` on an anonymous object type:
 * that has no runtime token for Nest to match, so the parameter could
 * never be injected and would silently stay `undefined` forever — a
 * decorative seam of exactly the kind this PR exists to remove.
 */
export const DELEGATION_CLOCK = 'DELEGATION_CLOCK' as const;

export interface DelegationClock {
    sleep(ms: number): Promise<void>;
}

@Injectable()
export class SubAgentDelegationRunnerService
    implements SubAgentDelegationRunner, SubAgentDelegationStarter
{
    private readonly logger = new Logger(SubAgentDelegationRunnerService.name);

    /**
     * Ceiling on the serialized `inputs` block inlined into the child's
     * brief. `inputs` is caller-supplied and unbounded, and the brief is
     * a stored Task description — so it is truncated with an explicit
     * marker rather than dropped (dropping is what made the field dead)
     * or written whole.
     */
    private static readonly MAX_INPUTS_CHARS = 4_000;

    constructor(
        private readonly agents: AgentRepository,
        private readonly runs: AgentRunRepository,
        private readonly tasks: TasksService,
        private readonly transitions: TaskTransitionService,
        // Agent Collaborators — the per-agent sub-agent allow-list. NOT
        // @Optional(): this is a security gate, and an unbound repository
        // would silently fail OPEN. TasksModule imports the agent-side
        // AgentsModule (which exports it), so it always resolves.
        private readonly collaborators: AgentCollaboratorRepository,
        @Optional() @Inject(DELEGATION_CLOCK) private readonly clock?: DelegationClock,
    ) {}

    async run(request: SubAgentDelegationRequest): Promise<SubAgentDelegationResult> {
        const answer = await this.start(request);
        if ('ended' in answer) return answer.ended;
        return awaitSubAgentRun({
            request,
            started: answer.started,
            readRun: (runId) => this.runs.findById(runId),
            sleep: (ms) => this.sleep(ms),
        });
    }

    /** Makes the child Task and its run, without waiting for the end of the run. */
    async start(request: SubAgentDelegationRequest): Promise<SubAgentDelegationStart> {
        // The request arrives already validated and NARROWED by
        // `SubAgentDelegationService`; the scope on it is the effective
        // scope. Never re-widen it — this only reads.
        const parent = await this.agents.findById(request.parentAgentId);
        if (!parent) {
            return this.ended(request, 'parent agent no longer exists');
        }
        // A legacy (null/null) parent yields `undefined` here: owner-only lookups (its child Task
        // still gets the explicit legacy stamp, below). Its raw `ownershipScopeOf` would mean "legacy
        // rows only" and hide a current-tenant child Agent or parent Task (#2213 punch list,
        // `sub-agent-delegation`). A stamped parent keeps its exact scope.
        const relationScope = ownershipRelationScopeOf(parent);

        const childAgentId = request.childAgentId ?? parent.id;
        const child = await this.agents.findByIdAndUser(childAgentId, parent.userId, relationScope);
        if (!child) {
            return this.ended(request, `child agent ${childAgentId} not found`);
        }
        // Cross-owner delegation would let a parent spend someone else's
        // budget and reach their scope. The narrowing step cannot catch
        // this because it never loads the agents.
        if (child.userId !== parent.userId) {
            return this.ended(request, 'child agent belongs to a different owner');
        }

        // Agent Collaborators — the allow-list layered on top of the
        // same-owner check. Self-delegation (childAgentId empty / equal
        // to the parent) is always admissible; a NAMED child must be an
        // `enabled` collaborator of the parent. This is a REFUSAL (typed
        // code, nothing ran), not a failure: the contract said no before
        // anything was spent. Checked HERE because this runner is the one
        // choke point every delegation path funnels through (chat tool,
        // workflow graph node, any future caller).
        if (childAgentId !== parent.id) {
            // An ARCHIVED agent is retired: it is the one terminal status
            // with no outgoing transitions, and `unarchive` deliberately
            // lands on PAUSED so a restored agent does not start running
            // again on its own. Spawning one as a sub-agent would run it
            // anyway — nothing downstream re-checks status, so this is the
            // gate. It matters now because the allow-list is what makes a
            // NAMED child reachable in the first place, and the rule row
            // outlives the archive: the Collaborators tab lists live
            // agents, so an enabled rule pointing at an agent the owner has
            // since archived is both invisible and still firing.
            if (child.status === AgentStatus.ARCHIVED) {
                const message = `agent ${childAgentId} is archived and cannot be spawned as a sub-agent`;
                this.logger.warn(
                    `Delegation ${request.delegationId} refused (collaborator-not-allowed): ${message}`,
                );
                return this.refused(request.delegationId, 'collaborator-not-allowed', message);
            }
            // AW-23 — a PAUSED child is the same kind of gate, for the
            // same reason: nothing downstream re-checks status, so
            // delegating to a paused agent would run it and make the
            // pause a lie on the one path a person never sees. Refused
            // rather than held: a delegation is a parent agent's
            // synchronous request, and the refusal is written into the
            // parent's run log so it can say why instead of stalling.
            if (child.status === AgentStatus.PAUSED) {
                const message = `agent ${childAgentId} is paused and cannot be spawned as a sub-agent`;
                this.logger.warn(
                    `Delegation ${request.delegationId} refused (collaborator-not-allowed): ${message}`,
                );
                return this.refused(request.delegationId, 'collaborator-not-allowed', message);
            }
            const rules = await this.collaborators.listForAgent(parent.id);
            const decision = evaluateCollaboratorDelegation(parent.id, childAgentId, rules);
            if (decision.allowed === false) {
                this.logger.warn(
                    `Delegation ${request.delegationId} refused (collaborator-not-allowed): ${decision.message}`,
                );
                return this.refused(request.delegationId, decision.refusalCode, decision.message);
            }
        }

        // Recover the parent Task from the parent RUN when the caller did
        // not name one.
        //
        // Without this the child is created as a fresh ROOT: the chain has
        // no audit linkage (a delegated Task looks unrelated to the work
        // that asked for it), and `TasksService.create`'s parent-chain
        // guard is skipped entirely because it is wholly inside an
        // `if (input.parentTaskId)`. The graph path in particular never
        // supplies `parentTaskId` — it only knows the run — so without
        // this recovery every delegated Task would be an orphan.
        const parentTaskId = await this.resolveParentTaskId(request);
        if (parentTaskId) {
            try {
                await this.tasks.getOne(parent.userId, parentTaskId, relationScope);
            } catch {
                return this.ended(request, 'parent Task not found');
            }
        }

        let childTask: Task;
        try {
            const childInput: Parameters<TasksService['create']>[1] = {
                title: this.titleFor(request),
                description: this.describe(request),
                parentTaskId,
                workId: request.scope.workId ?? null,
                // The child is raised BY an agent, not by a person. That
                // provenance is what lets the UI (and any later audit)
                // tell a delegated unit of work apart from one a human
                // filed.
                createdByType: 'agent',
                // The PARENT agent is the author of the delegation; the
                // child is merely assigned to execute it. Recording the
                // child here would lose who actually decided this work
                // should exist.
                createdById: request.parentAgentId,
                agentId: request.childAgentId ?? null,
                // Judgment layer G9 — the recursion bound, written by the
                // platform rather than declared by a caller.
                //
                // `request.depth` is the depth of THIS delegation (already
                // raised to the server-derived value by
                // `SubAgentDelegationService`), so the child sits one
                // deeper. This stamp is what the depth resolver reads back
                // on the next hop; without it the chain has no record of
                // itself and the cap is unenforceable.
                delegationDepth: (Number.isInteger(request.depth) ? request.depth : 0) + 1,
            };
            // A stamped parent: its exact scope, for the lookups and the stamp alike. A legacy
            // parent: owner-only lookups, and the child written with the parent's explicit
            // {null,null} stamp — never left for the request-ALS subscriber to fill.
            childTask = relationScope
                ? await this.tasks.create(parent.userId, childInput, relationScope)
                : await this.tasks.create(parent.userId, childInput, undefined, {
                      ownershipStamp: ownershipScopeOf(parent),
                  });
        } catch (error) {
            return this.ended(
                request,
                `could not create the child Task: ${(error as Error).message}`,
            );
        }

        const dispatch = await this.transitions.dispatchAgentRun(childTask, childAgentId, {
            dedupKey: `delegation:${request.delegationId}`,
            // The EFFECTIVE scope — `SubAgentDelegationService` already
            // narrowed it against the parent, and the port contract says
            // never to re-widen it.
            //
            // Passing it here is what makes "privilege can only ever
            // shrink going down the tree" true at RUNTIME. Until now this
            // runner read only `request.scope.workId` and dropped the
            // rest, so the narrowed tool list was computed and discarded:
            // an over-broad request was refused, but a child that WAS
            // admitted ran with its own agent's full tool set — and
            // `childAgentId` defaults to the parent, so by default the
            // child was the parent with every permission it holds.
            delegationScope: request.scope,
        });

        if (!dispatch.runId) {
            return this.ended(
                request,
                dispatch.error ? `dispatch refused: ${dispatch.error}` : 'dispatch produced no run',
            );
        }

        return { started: { runId: dispatch.runId, taskId: childTask.id, childAgentId } };
    }

    /**
     * The Task this delegation hangs off: the one the caller named, or
     * failing that the one the parent RUN belongs to.
     *
     * Never throws and never invents a link — an unresolvable parent
     * yields `null`, which is exactly the behaviour before this recovery
     * existed.
     */
    private async resolveParentTaskId(request: SubAgentDelegationRequest): Promise<string | null> {
        if (request.parentTaskId) return request.parentTaskId;
        if (!request.parentRunId) return null;
        try {
            const run = await this.runs.findById(request.parentRunId);
            return run?.taskId ?? null;
        } catch {
            return null;
        }
    }

    private sleep(ms: number): Promise<void> {
        if (this.clock) return this.clock.sleep(ms);
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    private titleFor(request: SubAgentDelegationRequest): string {
        const objective = request.objective.trim().replace(/\s+/g, ' ');
        return objective.length > 120 ? `${objective.slice(0, 117)}...` : objective;
    }

    /**
     * The child's brief. Success criteria and the result-shape hint are
     * included because the child agent reads its Task description as
     * part of its prompt — that is how the delegation's intent actually
     * reaches it.
     */
    private describe(request: SubAgentDelegationRequest): string {
        const lines = [request.objective.trim()];
        if (request.successCriteria?.length) {
            lines.push('', 'Success criteria:');
            for (const criterion of request.successCriteria) lines.push(`- ${criterion}`);
        }
        if (request.resultSchemaHint) {
            lines.push('', `Expected result shape: ${request.resultSchemaHint}`);
        }
        // `inputs` ARE inlined, bounded.
        //
        // The description is the only channel a delegation has into the
        // child's prompt, so anything left out of it never reaches the
        // child at all. Leaving `inputs` out meant every caller that
        // gathered context up front — the `delegateToAgent` chat tool's
        // `context` argument, an `agent.delegate` graph node's inputs —
        // had that context accepted, validated, narrowed and then
        // silently dropped, and the child answered the objective without
        // the data it was told it had while the delegation still reported
        // `completed`.
        //
        // Size (the original reason for dropping it) is handled by
        // truncating to MAX_INPUTS_CHARS with a visible marker, so the
        // child can tell "there was more" from "that was everything".
        const inputs = this.renderInputs(request.inputs);
        if (inputs) {
            lines.push('', 'Inputs:', inputs);
        }
        return lines.join('\n');
    }

    /**
     * Serialize `inputs` for the child's brief, or `null` when there is
     * nothing to say.
     *
     * Never throws: `inputs` is caller-supplied, and a value
     * `JSON.stringify` cannot handle (a cycle, a BigInt) must degrade to
     * "no inputs block" rather than turning a valid delegation into a
     * failure.
     */
    private renderInputs(inputs: SubAgentDelegationRequest['inputs']): string | null {
        if (!inputs || typeof inputs !== 'object' || Object.keys(inputs).length === 0) {
            return null;
        }
        let serialized: string;
        try {
            serialized = JSON.stringify(inputs, null, 2);
        } catch (error) {
            this.logger.warn(
                `Delegation inputs could not be serialized for the child brief: ${
                    (error as Error).message
                }`,
            );
            return null;
        }
        if (typeof serialized !== 'string' || serialized.length === 0) return null;
        const max = SubAgentDelegationRunnerService.MAX_INPUTS_CHARS;
        return serialized.length > max
            ? `${serialized.slice(0, max)}\n... [inputs truncated at ${max} characters]`
            : serialized;
    }

    private refused(
        delegationId: string,
        refusalCode: SubAgentDelegationRefusalCode,
        message: string,
    ): SubAgentDelegationStart {
        return { ended: refuseSubAgentDelegation(delegationId, refusalCode, message) };
    }

    private ended(request: SubAgentDelegationRequest, summary: string): SubAgentDelegationStart {
        this.logger.warn(`Delegation ${request.delegationId} failed: ${summary}`);
        return {
            ended: {
                delegationId: request.delegationId,
                status: 'failed',
                summary,
                output: null,
            },
        };
    }
}
