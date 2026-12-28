import { Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { AgentRepository } from '../database/repositories/agent.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { SkillBindingRepository } from '../database/repositories/skill-binding.repository';
import { SkillFileRepository } from '../database/repositories/skill-file.repository';
import type { Agent } from '../entities/agent.entity';
import { TOOL_GRANT_ENFORCER, type ToolGrantEnforcer } from '../policy/tool-grant.enforcer';
import { fitSkillsToTokenBudget, type SkillBudgetFit } from '../skills/skill-budget';
import type { AgentFileName } from './agent-file.service';
import {
    estimateTokens,
    PromptAssemblerService,
    type PromptMeasurement,
    type PromptSegmentName,
    type SegmentMeasurement,
    tokensForCharacters,
} from './prompt-assembler.service';
import {
    DEFAULT_SKILL_CONTEXT_TOKENS,
    loadRunSkills,
    PROMPT_RECENT_RUNS,
    recentRunsForPrompt,
    type RunSkill,
} from './run-prompt-inputs';

/** `under` 90 % of the limit, `near` it up to 100 %, `over` it (AW-07, FR-41). */
export type ContextLoadState = 'under' | 'near' | 'over';

export interface ContextLoadUse {
    /** What all of it would take. */
    usedTokens: number;
    /** `null` when there is no limit of its own. */
    budgetTokens: number | null;
    /** What no run reads of it. */
    skippedTokens: number;
    state: ContextLoadState;
}

export interface ContextLoadSection extends ContextLoadUse {
    name: PromptSegmentName;
}

export interface ContextLoadFile {
    name: AgentFileName;
    /** The section the file is in. `null` for `agent.yml`, whose text no run reads. */
    section: PromptSegmentName | null;
    /** The file alone. Its section can hold more than the file. */
    tokens: number;
    characters: number;
    /** How many characters at the start of the file no run reads. */
    skippedCharacters: number;
    skippedTokens: number;
}

/** What an Agent reads in a scheduled run, measured from what is saved now (AW-07, FR-46). */
export interface ContextLoadReport {
    total: ContextLoadUse & { budgetTokens: number };
    sections: ContextLoadSection[];
    files: ContextLoadFile[];
    skills: {
        bound: number;
        /** Left out whole, because the skills before them fill the limit. */
        skipped: string[];
    };
}

const NEAR_LIMIT = 0.9;

const FILES: ReadonlyArray<{
    name: AgentFileName;
    section: PromptSegmentName | null;
    column: 'soulMd' | 'agentsMd' | 'heartbeatMd' | 'toolsMd' | 'agentYml';
}> = [
    { name: 'SOUL.md', section: 'identity', column: 'soulMd' },
    { name: 'AGENTS.md', section: 'role', column: 'agentsMd' },
    { name: 'HEARTBEAT.md', section: 'operating-loop', column: 'heartbeatMd' },
    { name: 'TOOLS.md', section: 'tools', column: 'toolsMd' },
    { name: 'agent.yml', section: null, column: 'agentYml' },
];

/**
 * How much of what a person wrote for an Agent a run really reads (AW-07, FR-40 to FR-46).
 *
 * It asks {@link PromptAssemblerService} to write the prompt of a scheduled run from the saved
 * texts and reports the numbers. It starts no run, writes nothing and calls no model. A scheduled
 * run is the one kind whose prompt depends on saved texts alone: a Task or a chat adds its own.
 */
@Injectable()
export class ContextBudgetService {
    private readonly logger = new Logger(ContextBudgetService.name);

    constructor(
        private readonly agents: AgentRepository,
        private readonly runs: AgentRunRepository,
        private readonly assembler: PromptAssemblerService,
        @Optional() private readonly skillBindings?: SkillBindingRepository,
        @Optional() private readonly skillFiles?: SkillFileRepository,
        @Optional() @Inject(TOOL_GRANT_ENFORCER) private readonly toolGrants?: ToolGrantEnforcer,
    ) {}

    async report(userId: string, agentId: string): Promise<ContextLoadReport> {
        const agent = await this.agents.findByIdAndUser(agentId, userId);
        if (!agent) throw new NotFoundException(`Agent ${agentId} not found.`);

        const [recentRuns, skills] = await Promise.all([
            this.runs.findByAgent(agent.id, PROMPT_RECENT_RUNS, 0),
            this.skillsOf(agent),
        ]);
        const measured = this.assembler.measure({
            agent,
            kind: 'heartbeat',
            skills: skills.kept,
            recentRuns: recentRunsForPrompt(recentRuns),
        });
        return {
            total: totalUse(measured),
            sections: measured.segments.map((segment) => sectionUse(segment, skills)),
            files: FILES.map((file) => fileUse(file, agent, measured)),
            skills: {
                bound: skills.kept.length + skills.dropped.length,
                skipped: skills.dropped.map(({ skill }) => skill.slug),
            },
        };
    }

    private async skillsOf(agent: Agent): Promise<SkillBudgetFit<RunSkill>> {
        const { active } = await loadRunSkills(
            {
                bindings: this.skillBindings,
                files: this.skillFiles,
                grants: this.toolGrants,
                warn: (message) => this.logger.warn(message),
            },
            agent,
        );
        const budget = agent.maxSkillContextTokens ?? DEFAULT_SKILL_CONTEXT_TOKENS;
        return fitSkillsToTokenBudget(active, budget);
    }
}

function totalUse(measured: PromptMeasurement): ContextLoadReport['total'] {
    const usedTokens = measured.tokens;
    const budgetTokens = measured.capTokens;
    const skippedTokens = tokensForCharacters(measured.skippedCharacters);
    const state = stateOf(usedTokens, budgetTokens, skippedTokens);
    return { usedTokens, budgetTokens, skippedTokens, state };
}

function sectionUse(
    segment: SegmentMeasurement,
    skills: SkillBudgetFit<RunSkill>,
): ContextLoadSection {
    const leftOut = segment.name === 'skills' ? tokensOfDropped(skills) : 0;
    const usedTokens = segment.tokens + leftOut;
    const budgetTokens = segment.capTokens;
    const skippedTokens = tokensForCharacters(segment.skippedCharacters) + leftOut;
    const state = stateOf(usedTokens, budgetTokens, skippedTokens);
    return { name: segment.name, usedTokens, budgetTokens, skippedTokens, state };
}

function tokensOfDropped(skills: SkillBudgetFit<RunSkill>): number {
    return skills.dropped.reduce((sum, { skillTokens }) => sum + skillTokens, 0);
}

/** The file is always the first text of its section, so what the section loses first is the file. */
function fileUse(
    file: (typeof FILES)[number],
    agent: Agent,
    measured: PromptMeasurement,
): ContextLoadFile {
    const text = agent[file.column] ?? '';
    const section = measured.segments.find((segment) => segment.name === file.section);
    const skippedCharacters = Math.min(text.length, section?.skippedCharacters ?? 0);
    return {
        name: file.name,
        section: file.section,
        tokens: estimateTokens(text),
        characters: text.length,
        skippedCharacters,
        skippedTokens: tokensForCharacters(skippedCharacters),
    };
}

function stateOf(
    usedTokens: number,
    budgetTokens: number | null,
    skippedTokens: number,
): ContextLoadState {
    if (skippedTokens > 0) return 'over';
    if (budgetTokens === null) return 'under';
    if (usedTokens > budgetTokens) return 'over';
    if (usedTokens >= budgetTokens * NEAR_LIMIT) return 'near';
    return 'under';
}
