import { NotFoundException } from '@nestjs/common';
import { ContextBudgetService, type ContextLoadReport } from '../context-budget.service';
import { PromptAssemblerService, type AssembleInput } from '../prompt-assembler.service';

const TOOLS_LIMIT = 1500;
const TOTAL_LIMIT = 12_000;

/** Text of exactly this many tokens, each line different, so a cut in the wrong place shows. */
function textOf(tokens: number, name: string): string {
    const characters = tokens * 4;
    let text = '';
    for (let line = 1; text.length < characters; line += 1) text += `${name} line ${line}\n`;
    return text.slice(0, characters);
}

type AgentRow = AssembleInput['agent'];

function agentRow(overrides: Partial<AgentRow> = {}): AgentRow {
    return {
        id: 'agent-1',
        name: 'Scout',
        slug: 'scout',
        title: null,
        capabilities: null,
        maxSkillContextTokens: null,
        permissions: null,
        soulMd: null,
        agentsMd: null,
        heartbeatMd: null,
        toolsMd: null,
        agentYml: null,
        ...overrides,
    } as AgentRow;
}

interface BoundSkill {
    slug: string;
    body: string;
    priority: number;
}

function serviceFor(agent: AgentRow, skills: BoundSkill[] = []): ContextBudgetService {
    const agents = {
        findByIdAndUser: async (id: string, userId: string) =>
            id === agent.id && userId === 'karl' ? agent : null,
    };
    const runs = { findByAgent: async () => [] };
    const bindings = {
        resolveActive: async () =>
            skills.map(({ slug, body, priority }) => ({
                binding: { priority },
                skill: { id: slug, slug, instructionsMd: body, frontmatter: null },
            })),
    };
    return new ContextBudgetService(
        agents as never,
        runs as never,
        new PromptAssemblerService(),
        bindings as never,
    );
}

function fileOf(report: ContextLoadReport, name: string) {
    const file = report.files.find((candidate) => candidate.name === name);
    if (!file) throw new Error(`${name} is not in the report`);
    return file;
}

function sectionOf(report: ContextLoadReport, name: string) {
    const section = report.sections.find((candidate) => candidate.name === name);
    if (!section) throw new Error(`${name} is not in the report`);
    return section;
}

/** What a scheduled run of this Agent gets as its system message. */
function promptOf(agent: AgentRow): string {
    return new PromptAssemblerService().assemble({ agent, kind: 'heartbeat' }).systemMessage;
}

describe('ContextBudgetService', () => {
    it('says which part of a too long TOOLS.md no run reads', async () => {
        const toolsMd = textOf(TOOLS_LIMIT + 700, 'tool');
        const agent = agentRow({ toolsMd });
        const report = await serviceFor(agent).report('karl', 'agent-1');

        const file = fileOf(report, 'TOOLS.md');
        expect(file.skippedTokens).toBe(700);
        expect(sectionOf(report, 'tools')).toEqual({
            name: 'tools',
            usedTokens: TOOLS_LIMIT + 700,
            budgetTokens: TOOLS_LIMIT,
            skippedTokens: 700,
            state: 'over',
        });
        const prompt = promptOf(agent);
        expect(prompt.endsWith(toolsMd.slice(file.skippedCharacters))).toBe(true);
        expect(prompt).not.toContain(toolsMd.slice(file.skippedCharacters - 1));
    });

    it('finds the place where the reading starts when all sections together are too long', async () => {
        const soulMd = textOf(8_000, 'soul');
        const agentsMd = textOf(6_000, 'role');
        const agent = agentRow({ soulMd, agentsMd });
        const report = await serviceFor(agent).report('karl', 'agent-1');

        const soul = fileOf(report, 'SOUL.md');
        const read = soulMd.slice(soul.skippedCharacters);
        expect(soul.skippedCharacters).toBeGreaterThan(0);
        const prompt = promptOf(agent);
        expect(prompt).toContain(`\n${read}\n\n# ROLE (AGENTS.md)\n${agentsMd}`);
        expect(prompt).not.toContain(soulMd.slice(soul.skippedCharacters - 1));
        expect(fileOf(report, 'AGENTS.md').skippedCharacters).toBe(0);
        expect(report.total.state).toBe('over');
        expect(report.total.budgetTokens).toBe(TOTAL_LIMIT);
    });

    it('counts what both limits take from TOOLS.md', async () => {
        const toolsMd = textOf(TOOLS_LIMIT + 100, 'tool');
        const longRuns = agentRow({
            soulMd: textOf(200, 'soul'),
            toolsMd,
            maxSkillContextTokens: 20_000,
        });
        const skill = { slug: 'guide', body: textOf(11_000, 'guide'), priority: 1 };
        const report = await serviceFor(longRuns, [skill]).report('karl', 'agent-1');

        const tools = fileOf(report, 'TOOLS.md');
        expect(tools.skippedTokens).toBeGreaterThan(100);
        expect(fileOf(report, 'SOUL.md').skippedTokens).toBe(200);
        const message = new PromptAssemblerService().assemble({
            agent: longRuns,
            kind: 'heartbeat',
            skills: [skill],
        }).systemMessage;
        expect(message).toContain(`\n${toolsMd.slice(tools.skippedCharacters)}\n\n# ACTIVE`);
        expect(message).not.toContain(toolsMd.slice(tools.skippedCharacters - 1));
    });

    it.each([
        [1349, 'under'],
        [1350, 'near'],
        [1500, 'near'],
        [1501, 'over'],
    ])('a TOOLS.md of %i tokens is %s its limit', async (tokens, state) => {
        const agent = agentRow({ toolsMd: textOf(tokens, 'tool') });
        const report = await serviceFor(agent).report('karl', 'agent-1');
        expect(sectionOf(report, 'tools').state).toBe(state);
    });

    it('names the skills that do not fit any more', async () => {
        const skills = [
            { slug: 'research', body: textOf(3_000, 'research'), priority: 1 },
            { slug: 'writing', body: textOf(2_000, 'writing'), priority: 2 },
        ];
        const report = await serviceFor(agentRow(), skills).report('karl', 'agent-1');
        expect(report.skills).toEqual({ bound: 2, skipped: ['writing'] });
        const section = sectionOf(report, 'skills');
        expect(section.state).toBe('over');
        expect(section.skippedTokens).toBe(2_000);
    });

    it('says that agent.yml is not read, and answers nobody but the owner', async () => {
        const service = serviceFor(agentRow({ agentYml: 'name: Scout' }));
        const report = await service.report('karl', 'agent-1');
        expect(fileOf(report, 'agent.yml').section).toBeNull();
        expect(report.total.usedTokens).toBe(0);
        await expect(service.report('mia', 'agent-1')).rejects.toBeInstanceOf(NotFoundException);
    });
});
