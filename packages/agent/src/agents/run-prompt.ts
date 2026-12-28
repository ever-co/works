import type { AgentPromptPartName, AgentPromptSkill } from '@ever-works/contracts';
import type { AgentRunLogRepository } from '../database/repositories/agent-run-log.repository';
import type { Agent } from '../entities/agent.entity';
import { SUBMIT_TASK_REVIEW_TOOL } from '../tasks-domain/task-agent-review';
import type { AgentAiToolDefinition } from './agent-ai-dispatch-facade';
import type { AgentToolDescriptor } from './agent-tool.service';
import { estimateTokens, type AssembledPrompt } from './prompt-assembler.service';

/** Stands for the run a preview does not have. No row carries it. */
export const PREVIEW_RUN_ID = 'preview';

export function isPreview(runId: string | undefined): boolean {
    return runId === PREVIEW_RUN_ID;
}

export interface RunLogWriter {
    append(entry: Parameters<AgentRunLogRepository['append']>[0]): Promise<unknown>;
}

export const NO_RUN_LOG: RunLogWriter = { append: async () => undefined };

/** A block a run adds behind the parts of the prompt assembler. */
export interface AppendedPart {
    name: AgentPromptPartName;
    tokens: number;
}

export function appendedPart(name: AgentPromptPartName, block: string): AppendedPart {
    return { name, tokens: estimateTokens(block) };
}

interface RunSkill {
    slug: string;
    body: string;
    priority: number;
    files?: Array<{ filename: string; kind: string; sizeBytes: number }>;
}

export interface ResolvedRunSkills {
    active: RunSkill[];
    /** Skills whose every tool the Agent may not use. */
    suppressed: Array<Pick<RunSkill, 'slug' | 'body'>>;
}

export const NO_SKILLS: ResolvedRunSkills = { active: [], suppressed: [] };

export function promptSkill(
    skill: Pick<RunSkill, 'slug' | 'body'>,
    status: AgentPromptSkill['status'],
): AgentPromptSkill {
    return { slug: skill.slug, status, tokens: estimateTokens(skill.body) };
}

export interface BuiltPrompt {
    prompt: AssembledPrompt;
    /** An idle heartbeat that only reads: its write tools are withheld too. */
    observeOnly: boolean;
    appended: AppendedPart[];
    /** Every Skill of the Agent, with those that were left out. */
    skills: AgentPromptSkill[];
    includedSkills: RunSkill[];
    factsAreChosenLater: boolean;
}

export interface ToolOffer {
    tools: AgentToolDescriptor[];
    /** APW-08 T47: the run works on an App Work. */
    appWorkTask: boolean;
    taskWorkIds: Array<string | null> | undefined;
}

/** What `AgentRunService.previewRunNow` found. Secrets are still in the text. */
export interface RunNowPreview {
    agent: Agent;
    prompt: AssembledPrompt;
    appended: AppendedPart[];
    skills: AgentPromptSkill[];
    tools: AgentAiToolDefinition[];
    factsAreChosenLater: boolean;
}

export function toolDefinition(tool: AgentToolDescriptor): AgentAiToolDefinition {
    return {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters as unknown as Record<string, unknown>,
    };
}

export function withoutVerdictTool(tools: AgentToolDescriptor[]): AgentToolDescriptor[] {
    return tools.filter((tool) => tool.name !== SUBMIT_TASK_REVIEW_TOOL);
}

export function withStandingFiles(systemMessage: string, files: string | null): string {
    return [systemMessage, files].filter(Boolean).join('\n\n');
}
