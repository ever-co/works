import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
    SKILL_REPAIR_LABEL_PREFIX,
    canDelegateSkillRepair,
    deriveSkillCardState,
    skillRepairLabel,
    type SkillOpenRepair,
    type SkillRepairAction,
    type SkillRepairRunState,
} from '@ever-works/contracts';
import { DistributedTaskLockService } from '../cache/distributed-task-lock.service';
import type { OwnershipScope } from '../database/ownership-scope';
import { AgentRepository } from '../database/repositories/agent.repository';
import { SkillBindingRepository } from '../database/repositories/skill-binding.repository';
import { TaskRepository } from '../database/repositories/task.repository';
import { AgentStatus, type Agent } from '../entities/agent.entity';
import type { SkillBinding, SkillBindingTargetType } from '../entities/skill-binding.entity';
import type { Skill } from '../entities/skill.entity';
import { TaskStatus, type Task } from '../entities/task.entity';
import { TasksService, type RunTaskResult } from '../tasks-domain/tasks.service';
import { settleWithin } from './settle-within';
import { SkillReadinessService } from './skill-readiness.service';
import { nothingToRepair, skillRepairConflict } from './skill-refusals';
import { skillRepairTaskDescription, skillRepairTaskTitle } from './skill-repair-task';
import { SkillsService } from './skills.service';

export interface RepairSkillInput {
    action: SkillRepairAction;
    /** `attach`: where the Skill is attached. `targetId` is left out for the whole workspace. */
    targetType?: SkillBindingTargetType;
    targetId?: string | null;
    /** `delegate`: who repairs the Skill. */
    agentId?: string;
    /** `delegate`: cancel the repair that is open and start a new one. */
    restart?: boolean;
}

/** What a repair did, beside the Skill as it is now. */
export interface SkillRepairChange {
    bindingId?: string;
    unmutedCount?: number;
    taskId?: string;
    runId?: string | null;
    runState?: SkillRepairRunState;
    /** The check failed or takes longer than the answer: the Skill shows the verdict of before. */
    isStale?: boolean;
}

export interface SkillRepairOutcome {
    skill: Skill;
    change: SkillRepairChange;
    openRepair: SkillOpenRepair | null;
}

interface RunStart {
    runId: string | null;
    runState: SkillRepairRunState;
}

const CHECK_WITHIN_MS = 3_000;
/** Together with the reads and writes around them, these keep a delegated repair under two seconds. */
const CHECK_BEFORE_DELEGATING_WITHIN_MS = 500;
const START_RUN_WITHIN_MS = 1_000;

const OPENING_CLAIM_MS = 60_000;

const RUN_STARTING: RunStart = { runId: null, runState: 'starting' };
const RUN_FAILED: RunStart = { runId: null, runState: 'failed' };

/**
 * Skills shelf: repairs a Skill that no run can use, or hands the repair to an
 * Agent.
 *
 * Every step goes through the service that does the same from its own page, so
 * a repair never does more than the person could do there. A delegated repair
 * is an ordinary Task with a label naming the Skill; there is no other record
 * of it.
 */
@Injectable()
export class SkillRepairService {
    private readonly logger = new Logger(SkillRepairService.name);

    constructor(
        private readonly service: SkillsService,
        private readonly bindings: SkillBindingRepository,
        private readonly readiness: SkillReadinessService,
        private readonly agents: AgentRepository,
        private readonly tasks: TasksService,
        private readonly taskRows: TaskRepository,
        private readonly locks: DistributedTaskLockService,
    ) {}

    async repair(
        userId: string,
        skillId: string,
        input: RepairSkillInput,
        scope?: OwnershipScope,
    ): Promise<SkillRepairOutcome> {
        const skill = await this.service.getOne(userId, skillId, scope);
        const change = await this.carryOut(userId, skill, input, scope);
        const openRepairs = await this.openRepairsOf(userId, [skillId], scope);
        return {
            skill: await this.service.getOne(userId, skillId, scope),
            change,
            openRepair: openRepairs.get(skillId) ?? null,
        };
    }

    /**
     * The unfinished repair of each of these Skills. A Skill without one is
     * absent. Never throws: a shelf that can't read them still shows its Skills.
     */
    async openRepairsOf(
        userId: string,
        skillIds: readonly string[],
        scope?: OwnershipScope,
    ): Promise<Map<string, SkillOpenRepair>> {
        if (skillIds.length === 0) return new Map();
        try {
            return await this.readOpenRepairs(userId, skillIds, scope);
        } catch (error) {
            this.logger.warn(`Open repairs of ${skillIds.length} Skills not read: ${error}`);
            return new Map();
        }
    }

    private async carryOut(
        userId: string,
        skill: Skill,
        input: RepairSkillInput,
        scope?: OwnershipScope,
    ): Promise<SkillRepairChange> {
        switch (input.action) {
            case 'attach':
                return this.attach(userId, skill, input);
            case 'unmute':
                return this.unmute(userId, skill);
            case 'enable':
                await this.service.enable(userId, skill.id, scope);
                return {};
            case 'recheck':
                return { isStale: !(await this.checkAgain(skill, CHECK_WITHIN_MS)) };
            case 'delegate':
                return this.delegate(userId, skill, input, scope);
        }
    }

    private async attach(
        userId: string,
        skill: Skill,
        input: RepairSkillInput,
    ): Promise<SkillRepairChange> {
        const { targetType } = input;
        if (!targetType) {
            throw new BadRequestException('targetType is required to attach a Skill.');
        }
        const isWholeWorkspace = targetType === 'tenant';
        const targetId = isWholeWorkspace ? null : input.targetId;
        await this.refuseSecondBinding(userId, skill.id, targetType, targetId);
        try {
            const binding = await this.service.createBinding(userId, {
                skillId: skill.id,
                targetType,
                targetId,
            });
            return { bindingId: binding.id };
        } catch (error) {
            // Two requests at once: the database kept the first, and this one names it.
            await this.refuseSecondBinding(userId, skill.id, targetType, targetId);
            throw error;
        }
    }

    private async refuseSecondBinding(
        userId: string,
        skillId: string,
        targetType: SkillBindingTargetType,
        targetId?: string | null,
    ): Promise<void> {
        const bindings = await this.bindings.findBySkillId(skillId, userId);
        const existing = bindings.find((binding) => isBoundTo(binding, targetType, targetId));
        if (!existing) return;
        throw skillRepairConflict('bindingExists', 'This Skill is already attached there.', {
            bindingId: existing.id,
            isMuted: !existing.injectIntoAgent,
        });
    }

    private async unmute(userId: string, skill: Skill): Promise<SkillRepairChange> {
        const unmutedCount = await this.bindings.unmuteBySkillAndUser(skill.id, userId);
        const isChecked = await this.checkAgain(skill, CHECK_WITHIN_MS);
        return { unmutedCount, isStale: !isChecked };
    }

    /** Answers `false` when the check failed or takes longer. It then goes on by itself. */
    private async checkAgain(skill: Skill, withinMs: number): Promise<boolean> {
        const checking = this.readiness.refreshSkill(skill).then(
            () => true,
            (error) => {
                this.logger.warn(`Skill ${skill.id} was not checked again: ${error}`);
                return false;
            },
        );
        return settleWithin(checking, withinMs, false);
    }

    // ── An Agent repairs it ───────────────────────────────────────

    private async delegate(
        userId: string,
        skill: Skill,
        input: RepairSkillInput,
        scope?: OwnershipScope,
    ): Promise<SkillRepairChange> {
        const agent = await this.readAgent(userId, input.agentId, scope);
        await this.checkAgain(skill, CHECK_BEFORE_DELEGATING_WITHIN_MS);
        const cardState = deriveSkillCardState(skill);
        if (!canDelegateSkillRepair(cardState)) {
            throw nothingToRepair(cardState);
        }
        const task = await this.openTaskOnce(userId, skill, agent, input.restart === true, scope);
        const start = await this.startRun(userId, task.id, agent.id, scope);
        return { taskId: task.id, ...start };
    }

    private async readAgent(
        userId: string,
        agentId: string | undefined,
        scope?: OwnershipScope,
    ): Promise<Agent> {
        if (!agentId) {
            throw new BadRequestException('agentId is required to ask an Agent for a repair.');
        }
        const agent = await this.agents.findByIdAndUser(agentId, userId, scope);
        if (!agent || agent.status === AgentStatus.ARCHIVED) {
            throw new NotFoundException(`Agent ${agentId} not found.`);
        }
        return agent;
    }

    /** One request at a time opens the Task of a Skill; the others are told about it. */
    private async openTaskOnce(
        userId: string,
        skill: Skill,
        agent: Agent,
        isRestart: boolean,
        scope?: OwnershipScope,
    ): Promise<Task> {
        const claim = await this.locks.runExclusive(
            skillRepairLabel(skill.id),
            async () => {
                if (isRestart) {
                    await this.cancelOpenTasks(userId, skill.id, scope);
                } else {
                    await this.refuseSecondRepair(userId, skill.id, scope);
                }
                return this.createTask(userId, skill, agent, scope);
            },
            { ttlMs: OPENING_CLAIM_MS, maxLifetimeMs: OPENING_CLAIM_MS },
        );
        if (claim.result) return claim.result;
        await this.refuseSecondRepair(userId, skill.id, scope);
        throw skillRepairConflict('repairInProgress', 'This repair is being started already.', {});
    }

    private async refuseSecondRepair(
        userId: string,
        skillId: string,
        scope?: OwnershipScope,
    ): Promise<void> {
        const openRepairs = await this.readOpenRepairs(userId, [skillId], scope);
        const existing = openRepairs.get(skillId);
        if (!existing) return;
        throw skillRepairConflict('repairInProgress', 'This Skill is being repaired already.', {
            ...existing,
        });
    }

    private async cancelOpenTasks(
        userId: string,
        skillId: string,
        scope?: OwnershipScope,
    ): Promise<void> {
        for (const task of await this.findOpenTasks(userId, skillId, scope)) {
            await this.tasks.transition(userId, task.id, TaskStatus.CANCELLED, {}, scope);
        }
    }

    private async createTask(
        userId: string,
        skill: Skill,
        agent: Agent,
        scope?: OwnershipScope,
    ): Promise<Task> {
        const task = await this.tasks.create(
            userId,
            {
                title: skillRepairTaskTitle(skill),
                description: skillRepairTaskDescription(skill),
                status: TaskStatus.TODO,
                labels: [skillRepairLabel(skill.id)],
                agentId: agent.id,
                createdByType: 'user',
                createdById: userId,
                // Only its owner sees a Skill, and this Task carries its name and what it needs.
                derivedFromPrivate: true,
            },
            scope,
        );
        await this.tasks.addAssignee(userId, task.id, 'agent', agent.id, scope);
        return task;
    }

    /** The Task is the record of the repair: when its run can't start, it stays open. */
    private async startRun(
        userId: string,
        taskId: string,
        agentId: string,
        scope?: OwnershipScope,
    ): Promise<RunStart> {
        const starting = this.tasks.runTask(userId, taskId, { agentId }, scope).then(
            (result) => {
                const start = runStartOf(result);
                if (start.runState === 'failed') {
                    this.logger.warn(`Repair Task ${taskId}: no run started: ${result.error}`);
                }
                return start;
            },
            (error) => {
                this.logger.warn(`Repair Task ${taskId}: no run started: ${error}`);
                return RUN_FAILED;
            },
        );
        return settleWithin(starting, START_RUN_WITHIN_MS, RUN_STARTING);
    }

    private async readOpenRepairs(
        userId: string,
        skillIds: readonly string[],
        scope?: OwnershipScope,
    ): Promise<Map<string, SkillOpenRepair>> {
        const labelPrefix =
            skillIds.length === 1 ? skillRepairLabel(skillIds[0]) : SKILL_REPAIR_LABEL_PREFIX;
        const tasks = await this.taskRows.findOpenByLabelPrefix(userId, labelPrefix, scope);
        const names = await this.agentNamesOf(userId, tasks);
        const openRepairs = new Map<string, SkillOpenRepair>();
        for (const skillId of skillIds) {
            const task = tasks.find((candidate) => repairs(candidate, skillId));
            if (task) openRepairs.set(skillId, openRepairOf(task, names));
        }
        return openRepairs;
    }

    private async findOpenTasks(
        userId: string,
        skillId: string,
        scope?: OwnershipScope,
    ): Promise<Task[]> {
        const label = skillRepairLabel(skillId);
        const tasks = await this.taskRows.findOpenByLabelPrefix(userId, label, scope);
        return tasks.filter((task) => repairs(task, skillId));
    }

    private async agentNamesOf(userId: string, tasks: Task[]): Promise<Map<string, string>> {
        const ids = tasks.flatMap((task) => (task.agentId ? [task.agentId] : []));
        if (ids.length === 0) return new Map();
        const agents = await this.agents.findManyByIdsForUser(userId, [...new Set(ids)]);
        return new Map(agents.map((agent) => [agent.id, agent.name]));
    }
}

function isBoundTo(
    binding: SkillBinding,
    targetType: SkillBindingTargetType,
    targetId?: string | null,
): boolean {
    if (binding.targetType !== targetType) return false;
    if (targetType === 'tenant') return true;
    return binding.targetId === targetId;
}

function repairs(task: Task, skillId: string): boolean {
    return task.labels?.includes(skillRepairLabel(skillId)) ?? false;
}

function openRepairOf(task: Task, agentNames: Map<string, string>): SkillOpenRepair {
    const agentName = task.agentId ? agentNames.get(task.agentId) : undefined;
    return {
        taskId: task.id,
        taskSlug: task.slug,
        agentId: agentName === undefined ? null : (task.agentId ?? null),
        agentName: agentName ?? null,
        openedAt: new Date(task.createdAt).toISOString(),
        openedById: task.createdById,
    };
}

function runStartOf(result: RunTaskResult): RunStart {
    if (result.dispatched) return { runId: result.runId, runState: 'started' };
    if (result.parked) return { runId: result.runId, runState: 'queued' };
    return { runId: result.runId, runState: 'failed' };
}
