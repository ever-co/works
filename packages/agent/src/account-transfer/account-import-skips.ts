import { Injectable } from '@nestjs/common';
import { AgentExportService } from '../agents/agent-export.service';
import { SkillsService } from '../skills/skills.service';
import { isSameEntryName } from '../utils/free-slug';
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
 * import applies: an Agent or a Skill whose slug the account or an earlier row of the file
 * already uses, and a Skill that did not belong to the account in the file.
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

    /** An Agent is skipped when the account, or an earlier row of the file, has its name already. */
    private async countSkippedAgents(userId: string, agents: ExportedAgent[]): Promise<number> {
        const createdNames: string[] = [];
        let skipped = 0;
        for (const agent of agents) {
            if (this.agentExport.accountImportSlugOf(agent) === null) {
                continue;
            }
            const { name } = agent.identity;
            const isRepeat = createdNames.some((created) => isSameEntryName(created, name));
            const isSkipped = isRepeat || (await this.agentExport.isImportSlugTaken(userId, agent));
            if (isSkipped) {
                skipped += 1;
            } else {
                createdNames.push(name);
            }
        }
        return skipped;
    }

    private async countSkippedSkills(userId: string, skills: ExportedSkill[]): Promise<number> {
        const takenByEarlierRows = new Set<string>();
        let skipped = 0;
        for (const skill of skills) {
            const skippedOnImport = await this.isSkillSkipped(userId, skill, takenByEarlierRows);
            if (skippedOnImport) {
                skipped += 1;
            }
        }
        return skipped;
    }

    private async isSkillSkipped(
        userId: string,
        skill: ExportedSkill,
        takenByEarlierRows: Set<string>,
    ): Promise<boolean> {
        if (skill.ownerType !== 'tenant') {
            return true;
        }
        if (!hasSlugSource(skill)) {
            return false;
        }
        const slug = this.skills.accountSlugOf(skill);
        if (!slug) {
            return false;
        }
        return this.isTaken(slug, takenByEarlierRows, () =>
            this.skills.isAccountSlugTaken(userId, skill),
        );
    }

    /**
     * The import creates the rows of a file one after the other, so a slug an earlier row of the
     * same file takes is as taken as one the account already uses. Only a row the import creates
     * takes its slug.
     */
    private async isTaken(
        slug: string,
        takenByEarlierRows: Set<string>,
        isTakenOnAccount: () => Promise<boolean>,
    ): Promise<boolean> {
        if (takenByEarlierRows.has(slug)) {
            return true;
        }
        const takenOnAccount = await isTakenOnAccount();
        if (takenOnAccount) {
            return true;
        }
        takenByEarlierRows.add(slug);
        return false;
    }
}
