import { AccountImportSkipCounter } from './account-import-skips';
import type { AgentExportService } from '../agents/agent-export.service';
import type { SkillsService } from '../skills/skills.service';
import type { ExportedAgent, ExportedSkill } from './agents-skills-tasks-types';

function agent(slug: string): ExportedAgent {
    return { __kind: 'agent', identity: { name: slug, slug } } as unknown as ExportedAgent;
}

function skill(slug: string, ownerType: ExportedSkill['ownerType'] = 'tenant'): ExportedSkill {
    return { __kind: 'skill', ownerType, slug, title: slug } as unknown as ExportedSkill;
}

function counterWith(takenAgents: string[], takenSkills: string[]) {
    const isImportSlugTaken = jest.fn((_userId: string, envelope: ExportedAgent) =>
        Promise.resolve(takenAgents.includes(envelope.identity.slug)),
    );
    const isAccountSlugTaken = jest.fn((_userId: string, input: { slug?: string }) =>
        Promise.resolve(takenSkills.includes(input.slug ?? '')),
    );
    const agentExport = { isImportSlugTaken } as unknown as AgentExportService;
    const skills = { isAccountSlugTaken } as unknown as SkillsService;
    const counter = new AccountImportSkipCounter(agentExport, skills);
    return { counter, isImportSlugTaken, isAccountSlugTaken };
}

describe('AccountImportSkipCounter', () => {
    it('counts the Agents and Skills whose slug the account already uses', async () => {
        const { counter } = counterWith(['harbor-writer'], ['harbor-notes']);
        const counts = await counter.countSkippedOnImport('u1', {
            agents: [agent('harbor-writer'), agent('harbor-editor')],
            skills: [skill('harbor-notes'), skill('release-notes'), skill('style-guide')],
        });
        expect(counts).toEqual({ agents: 1, skills: 1 });
    });

    it('counts a Skill that did not belong to the account, without a lookup', async () => {
        const { counter, isAccountSlugTaken } = counterWith([], []);
        const counts = await counter.countSkippedOnImport('u1', {
            agents: [],
            skills: [skill('work-notes', 'work'), skill('mission-notes', 'mission')],
        });
        expect(counts).toEqual({ agents: 0, skills: 2 });
        expect(isAccountSlugTaken).not.toHaveBeenCalled();
    });

    it('leaves out a Skill row with neither a slug nor a title', async () => {
        const { counter, isAccountSlugTaken } = counterWith([], []);
        const broken = { __kind: 'skill', ownerType: 'tenant' } as unknown as ExportedSkill;
        const counts = await counter.countSkippedOnImport('u1', { agents: [], skills: [broken] });
        expect(counts).toEqual({ agents: 0, skills: 0 });
        expect(isAccountSlugTaken).not.toHaveBeenCalled();
    });

    it('asks for the importing account', async () => {
        const { counter, isImportSlugTaken, isAccountSlugTaken } = counterWith([], []);
        await counter.countSkippedOnImport('u1', {
            agents: [agent('harbor-writer')],
            skills: [skill('harbor-notes')],
        });
        expect(isImportSlugTaken).toHaveBeenCalledWith('u1', expect.anything());
        expect(isAccountSlugTaken).toHaveBeenCalledWith('u1', expect.anything());
    });
});
