import type { SkillBindingRepository } from '../database/repositories/skill-binding.repository';
import type { SkillFileRepository } from '../database/repositories/skill-file.repository';
import type { AgentRun } from '../entities/agent-run.entity';
import type { Agent } from '../entities/agent.entity';
import { filterSkillsByToolGrants, type SuppressedSkill } from '../policy/skill-activation';
import type { ToolGrantEnforcer } from '../policy/tool-grant.enforcer';
import type { AssembleInput } from './prompt-assembler.service';

/**
 * What a run puts into its prompt besides the Agent's own files. The run and the report of the
 * Instructions tab (`ContextBudgetService`) both load it here, so both measure the same
 * text.
 */

/** How many of the latest runs a prompt names. */
export const PROMPT_RECENT_RUNS = 5;

/** Used when an Agent has no `maxSkillContextTokens` of its own. */
export const DEFAULT_SKILL_CONTEXT_TOKENS = 4000;

type SkillFileManifest = Array<{ filename: string; kind: string; sizeBytes: number }>;

export interface RunSkill {
    slug: string;
    body: string;
    priority: number;
    files?: SkillFileManifest;
}

export interface RunSkillCandidate {
    skillId: string;
    slug: string;
    body: string;
    priority: number;
    allowedTools: string[] | null;
}

/** Each source is optional, as it is in the run: without bindings there are no skills. */
export interface RunSkillSources {
    bindings?: Pick<SkillBindingRepository, 'resolveActive'>;
    files?: Pick<SkillFileRepository, 'findBySkillIds'>;
    grants?: Pick<ToolGrantEnforcer, 'resolve'>;
    warn: (message: string) => void;
}

export interface RunSkills {
    active: RunSkill[];
    /** Left out because the tool-grant matrix refuses every tool they declare. */
    suppressed: SuppressedSkill<RunSkillCandidate>[];
}

export async function loadRunSkills(sources: RunSkillSources, agent: Agent): Promise<RunSkills> {
    if (!sources.bindings) return { active: [], suppressed: [] };
    const rows = await sources.bindings.resolveActive({
        userId: agent.userId,
        agentId: agent.id,
        workId: agent.workId ?? undefined,
        missionId: agent.missionId ?? undefined,
        ideaId: agent.ideaId ?? undefined,
        forAgentRun: true,
    });
    const candidates = rows.map(({ binding, skill }) => ({
        skillId: skill.id,
        slug: skill.slug,
        body: skill.instructionsMd,
        priority: binding.priority,
        allowedTools: skill.frontmatter?.allowedTools ?? null,
    }));
    const grants = await loadGrants(sources, agent);
    const { active, suppressed } = filterSkillsByToolGrants(candidates, grants);
    const manifests = await loadSkillManifests(sources, agent, active);
    const skills = active.map(({ skillId, slug, body, priority }) => {
        const files = manifests.get(skillId);
        if (!files) return { slug, body, priority };
        return { slug, body, priority, files };
    });
    return { active: skills, suppressed };
}

/**
 * The grant matrix for skill activation, or `null` when no enforcer is wired (which leaves every
 * skill active). Never throws: a failed lookup must not take the Agent's skills away.
 */
async function loadGrants(sources: RunSkillSources, agent: Agent) {
    if (!sources.grants) return null;
    try {
        return await sources.grants.resolve({
            userId: agent.userId,
            agentId: agent.id,
            workId: agent.workId ?? null,
            organizationId: agent.organizationId ?? null,
            tenantId: agent.tenantId ?? null,
        });
    } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        sources.warn(
            `Agent ${agent.id}: tool-grant resolution failed during skill activation; all bound skills stay active: ${reason}`,
        );
        return null;
    }
}

/** The companion files of each skill, in one query. Never throws: no list is better than no run. */
async function loadSkillManifests(
    sources: RunSkillSources,
    agent: Agent,
    skills: readonly RunSkillCandidate[],
): Promise<Map<string, SkillFileManifest>> {
    const manifests = new Map<string, SkillFileManifest>();
    if (!sources.files || skills.length === 0) return manifests;
    try {
        const skillIds = skills.map((skill) => skill.skillId);
        const files = await sources.files.findBySkillIds(skillIds, agent.userId);
        for (const { skillId, filename, kind, sizeBytes } of files) {
            const manifest = manifests.get(skillId) ?? [];
            manifest.push({ filename, kind, sizeBytes });
            manifests.set(skillId, manifest);
        }
    } catch (err) {
        sources.warn(
            `Skill-file manifest lookup failed for agent ${agent.id}; skills inject without manifests: ${err}`,
        );
    }
    return manifests;
}

type RecentRunRow = Pick<AgentRun, 'status'> & {
    startedAt?: Date | string | null;
    createdAt?: Date | string | null;
    summary?: string | null;
};

export function recentRunsForPrompt(
    runs: readonly RecentRunRow[],
): NonNullable<AssembleInput['recentRuns']> {
    return runs.map((run) => ({
        at: isoTime(run.startedAt ?? run.createdAt ?? new Date()),
        status: run.status,
        summary: run.summary ?? null,
    }));
}

function isoTime(time: Date | string): string {
    if (time instanceof Date) return time.toISOString();
    return String(time);
}
