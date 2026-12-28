import { AgentRunService } from '../agent-run.service';
import { PromptAssemblerService } from '../prompt-assembler.service';
import { RunScopeDescriptionService } from '../run-scope-description.service';
import {
    AgentAvatarMode,
    AgentIdleBehavior,
    AgentScope,
    AgentStatus,
} from '../../entities/agent.entity';
import type { Agent } from '../../entities/agent.entity';

/** A run is told what its Mission, Idea or Work is about, whatever started it. */
function makeAgent(over: Partial<Agent> = {}): Agent {
    return {
        id: 'a1',
        userId: 'u1',
        scope: AgentScope.TENANT,
        missionId: null,
        ideaId: null,
        workId: null,
        name: 'CEO',
        slug: 'ceo',
        title: null,
        capabilities: null,
        aiProviderId: null,
        modelId: 'gpt-4o-mini',
        maxSkillContextTokens: 4000,
        memoryRecallEnabled: true,
        status: AgentStatus.ACTIVE,
        permissions: {
            canCreateAgents: false,
            canAssignTasks: false,
            canEditSkills: false,
            canEditAgentFiles: false,
            canSpend: false,
            canCommitToRepo: false,
            canOpenPullRequests: false,
            canCallExternalTools: false,
        },
        targets: null,
        heartbeatCadence: null,
        idleBehavior: AgentIdleBehavior.PROPOSE,
        nextHeartbeatAt: null,
        lastRunAt: null,
        lastRunStatus: null,
        errorCount: 0,
        pauseAfterFailures: 3,
        avatarMode: AgentAvatarMode.INITIALS,
        avatarIcon: null,
        avatarImageUploadId: null,
        soulMd: '# Who I am\nThe boss.',
        agentsMd: null,
        heartbeatMd: null,
        toolsMd: null,
        agentYml: null,
        contentHash: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...over,
    } as Agent;
}

describe('AgentRunService: what the run is about', () => {
    const DESCRIPTION = 'Work "Bakery website":\nShows the bread of the day.';
    const TASK = { title: 'Fix the menu', workId: 'work-1' };
    let describeScope: jest.Mock;

    beforeEach(() => {
        describeScope = jest.fn().mockResolvedValue(DESCRIPTION);
    });

    function makeService(): AgentRunService {
        const service = new AgentRunService(
            { findById: jest.fn().mockResolvedValue(makeAgent()) } as any,
            {
                findByAgent: jest.fn().mockResolvedValue([]),
                markFailed: jest.fn().mockResolvedValue(undefined),
                markCompleted: jest.fn().mockResolvedValue(undefined),
            } as any,
            { append: jest.fn().mockResolvedValue(undefined) } as any,
            { findByAgentId: jest.fn().mockResolvedValue(null) } as any,
            new PromptAssemblerService(),
            { resolveActive: jest.fn().mockResolvedValue([]) } as any,
            { log: jest.fn().mockResolvedValue(undefined) } as any,
        );
        Object.assign(service, {
            runTasks: { findById: jest.fn().mockResolvedValue(TASK) },
            scopeDescriptions: { describe: describeScope },
        });
        return service;
    }

    const run = { runId: 'r1', agentId: 'a1', userId: 'u1' };

    it('adds the description after the ids a Task run already had', async () => {
        const ids = 'Task scope: mission=none, idea=none, work=work-1';
        const result = await makeService().execute({
            ...run,
            kind: 'task',
            taskId: 't1',
            immediateInput: 'Do the Task',
            scopeContext: ids,
        });

        expect(result.prompt?.systemMessage).toContain(
            `<scope-context>\n${ids}\n\n${DESCRIPTION}\n</scope-context>`,
        );
        expect(describeScope).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), TASK);
    });

    it('tells a scheduled run too, which sends no scope of its own', async () => {
        const result = await makeService().execute({ ...run, kind: 'heartbeat' });

        expect(result.prompt?.systemMessage).toContain(
            `<scope-context>\n${DESCRIPTION}\n</scope-context>`,
        );
        expect(describeScope).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), null);
    });

    it('keeps the marks and the line of ids when every text is as long as it can be', async () => {
        const longest = 'n'.repeat(200);
        const row = { title: longest, name: longest, description: 'd'.repeat(5_000) };
        const rows = { findOne: jest.fn().mockResolvedValue(row) } as any;
        const task = { missionId: 'mission-1', ideaId: 'idea-1', workId: 'work-1' };
        const service = makeService();
        Object.assign(service, {
            runTasks: { findById: jest.fn().mockResolvedValue(task) },
            scopeDescriptions: new RunScopeDescriptionService(rows, rows, rows),
        });
        const sent = `Task TASK-1234567890A: ${'t'.repeat(200)}\nStatus: in_progress\nPriority: urgent`;

        const result = await service.execute({
            ...run,
            kind: 'chat',
            taskId: 't1',
            immediateInput: 'How is it going?',
            scopeContext: sent,
        });

        expect(result.prompt?.systemMessage).toContain(`<scope-context>\n${sent}`);
        expect(result.prompt?.truncations).toEqual([]);
    });

    it('leaves the prompt as it was when there is nothing to say', async () => {
        describeScope.mockResolvedValue(null);
        const result = await makeService().execute({ ...run, kind: 'heartbeat' });

        expect(result.prompt?.systemMessage).not.toContain('<scope-context>');
    });
});
