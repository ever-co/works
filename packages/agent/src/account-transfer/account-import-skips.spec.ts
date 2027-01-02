import { AccountImportSkipCounter } from './account-import-skips';
import type { AgentExportService } from '../agents/agent-export.service';
import type { SkillsService } from '../skills/skills.service';
import type { ExportedAgent, ExportedSkill } from './agents-skills-tasks-types';

function agent(slug: string, scope = 'tenant', exportedSlug = slug): ExportedAgent {
    const identity = { name: slug, slug: exportedSlug, scope };
    return { __kind: 'agent', identity } as unknown as ExportedAgent;
}

/** Stands in for the import's own rule: the name gives the slug, and a Work Agent is refused. */
function slugUnlessRefused(envelope: ExportedAgent): string | null {
    if (envelope.identity.scope !== 'tenant') {
        return null;
    }
    return envelope.identity.name;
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
    const accountImportSlugOf = jest.fn(slugUnlessRefused);
    const accountSlugOf = jest.fn((input: { slug?: string }) => input.slug ?? '');
    const agentExport = { isImportSlugTaken, accountImportSlugOf } as unknown as AgentExportService;
    const skills = { isAccountSlugTaken, accountSlugOf } as unknown as SkillsService;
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

    it('counts the second of two Agents of the file whose names give the same slug', async () => {
        const { counter, isImportSlugTaken } = counterWith([], []);
        const counts = await counter.countSkippedOnImport('u1', {
            agents: [
                agent('harbor-writer-imported', 'tenant', 'harbor-writer-2'),
                agent('harbor-writer-imported', 'tenant', 'harbor-writer-3'),
            ],
            skills: [],
        });
        expect(counts).toEqual({ agents: 1, skills: 0 });
        expect(isImportSlugTaken).toHaveBeenCalledTimes(1);
    });

    it('counts none of two Agents whose different names give one slug', async () => {
        const { counter } = counterWith([], []);
        const counts = await counter.countSkippedOnImport('u1', {
            agents: [agent('C++ Reviewer'), agent('C# Reviewer'), agent('c# reviewer')],
            skills: [],
        });
        expect(counts).toEqual({ agents: 1, skills: 0 });
    });

    it('lets only a row the import creates take its slug', async () => {
        const { counter } = counterWith(['harbor-editor'], []);
        const counts = await counter.countSkippedOnImport('u1', {
            agents: [
                agent('harbor-writer', 'work'),
                agent('harbor-writer'),
                agent('harbor-editor'),
                agent('harbor-editor'),
            ],
            skills: [],
        });
        expect(counts).toEqual({ agents: 2, skills: 0 });
    });

    it('counts the second of two Skills of the file with the same slug', async () => {
        const { counter } = counterWith([], []);
        const counts = await counter.countSkippedOnImport('u1', {
            agents: [],
            skills: [skill('harbor-notes', 'work'), skill('harbor-notes'), skill('harbor-notes')],
        });
        expect(counts).toEqual({ agents: 0, skills: 2 });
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
