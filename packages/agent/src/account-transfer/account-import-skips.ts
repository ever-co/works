import { Injectable } from '@nestjs/common';
import { AgentExportService } from '../agents/agent-export.service';
import { SkillsService } from '../skills/skills.service';
import type { ExportedAgent, ExportedSkill } from './agents-skills-tasks-types';

/** How many of a file's Agents and Skills an account import will skip. */
export interface ImportSkipCounts {
    agents: number;
    skills: number;
}

/**
 * A file row is untrusted: one with neither a slug nor a title is refused by the import with an
 * error, which it lists apart from the skipped rows.
 */
function hasSlugSource(skill: ExportedSkill): boolean {
    const slugGiven = typeof skill.slug === 'string';
    const titleGiven = typeof skill.title === 'string';
    return slugGiven || titleGiven;
}

/**
 * Counts, before an account import runs, the Agents and Skills it will skip, with the rules the
 * import applies: an Agent or a Skill whose slug the account already uses, and a Skill that did
 * not belong to the account in the file.
 */
@Injectable()
export class AccountImportSkipCounter {
    constructor(
        private readonly agentExport: AgentExportService,
        private readonly skills: SkillsService,
    ) {}

    async countSkippedOnImport(
        userId: string,
        tail: { agents: ExportedAgent[]; skills: ExportedSkill[] },
    ): Promise<ImportSkipCounts> {
        const agents = await this.countSkippedAgents(userId, tail.agents);
        const skills = await this.countSkippedSkills(userId, tail.skills);
        return { agents, skills };
    }

    private async countSkippedAgents(userId: string, agents: ExportedAgent[]): Promise<number> {
        let skipped = 0;
        for (const agent of agents) {
            const taken = await this.agentExport.isImportSlugTaken(userId, agent);
            if (taken) {
                skipped += 1;
            }
        }
        return skipped;
    }

    private async countSkippedSkills(userId: string, skills: ExportedSkill[]): Promise<number> {
        let skipped = 0;
        for (const skill of skills) {
            const skippedOnImport = await this.isSkillSkipped(userId, skill);
            if (skippedOnImport) {
                skipped += 1;
            }
        }
        return skipped;
    }

    private async isSkillSkipped(userId: string, skill: ExportedSkill): Promise<boolean> {
        if (skill.ownerType !== 'tenant') {
            return true;
        }
        if (!hasSlugSource(skill)) {
            return false;
        }
        return this.skills.isAccountSlugTaken(userId, skill);
    }
}
