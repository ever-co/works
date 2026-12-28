import { AgentRunService } from '../agent-run.service';
import { PromptAssemblerService } from '../prompt-assembler.service';
import {
    AgentAvatarMode,
    AgentIdleBehavior,
    AgentScope,
    AgentStatus,
} from '../../entities/agent.entity';
import type { Agent } from '../../entities/agent.entity';
import type { MemoryFactRecall } from '../../services/memory-fact-recall.service';

/** AW-07 FR-19..24: every run carries the facts a person saved on the Memory page. */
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

const RECALLED: MemoryFactRecall = {
    status: 'injected',
    block: '<memory_facts>\n- Our invoices are always in euros\n</memory_facts>',
    factIds: ['fact-1'],
    pinnedCount: 1,
    matchedCount: 0,
    leftOutCount: 0,
    approxTokens: 16,
    matching: 'meaning',
};

describe('AgentRunService: facts of the Memory page', () => {
    let agent: Agent;
    let runs: any;
    let runLogs: { append: jest.Mock };
    let runTasks: { findById: jest.Mock };
    let memoryFacts: { recall: jest.Mock; countUse: jest.Mock };

    beforeEach(() => {
        agent = makeAgent();
        runs = {
            findById: jest.fn().mockResolvedValue({ gateAttempts: 0 }),
            findByAgent: jest.fn().mockResolvedValue([]),
            markFailed: jest.fn().mockResolvedValue(undefined),
            markCompleted: jest.fn().mockResolvedValue(undefined),
        };
        runLogs = { append: jest.fn().mockResolvedValue(undefined) };
        runTasks = {
            findById: jest.fn().mockResolvedValue({
                title: 'Write the March invoice',
                description: 'For the school in Porto',
            }),
        };
        memoryFacts = {
            recall: jest.fn().mockResolvedValue(RECALLED),
            countUse: jest.fn().mockResolvedValue(undefined),
        };
    });

    /** Named instead of positional: the constructor has a long tail of optional services. */
    function makeService(): AgentRunService {
        const service = new AgentRunService(
            { findById: jest.fn().mockImplementation(async () => agent) } as any,
            runs,
            runLogs as any,
            { findByAgentId: jest.fn().mockResolvedValue(null) } as any,
            new PromptAssemblerService(),
            { resolveActive: jest.fn().mockResolvedValue([]) } as any,
            { log: jest.fn().mockResolvedValue(undefined) } as any,
        );
        Object.assign(service, { runTasks, memoryFacts });
        return service;
    }

    const run = { runId: 'r1', agentId: 'a1', userId: 'u1' };
    const taskRun = {
        ...run,
        kind: 'task' as const,
        taskId: 't1',
        immediateInput: 'You are assigned to a Task. Do it.',
    };

    const factRows = () =>
        runLogs.append.mock.calls
            .map(([row]) => row)
            .filter((row) => row.step === 'memory-recall' && row.metadata?.source === 'facts');

    it('adds the facts to a Task run, looked for with the words of the Task', async () => {
        const result = await makeService().execute(taskRun);

        expect(memoryFacts.recall).toHaveBeenCalledWith({
            agent,
            query: 'Write the March invoice\nFor the school in Porto',
        });
        expect(result.prompt?.systemMessage.endsWith(RECALLED.block)).toBe(true);
        expect(memoryFacts.countUse).toHaveBeenCalledWith(['fact-1'], 'u1');
    });

    it('looks for facts with the message of a chat and the instructions of a scheduled run', async () => {
        agent = makeAgent({ heartbeatMd: 'Check the unpaid invoices' });
        await makeService().execute({ ...run, kind: 'chat', immediateInput: 'Which currency?' });
        await makeService().execute({ ...run, kind: 'heartbeat' });

        expect(memoryFacts.recall.mock.calls.map(([input]) => input.query)).toEqual([
            'Which currency?',
            'Check the unpaid invoices',
        ]);
    });

    it('falls back to the message when the Task cannot be read', async () => {
        runTasks.findById.mockRejectedValue(new Error('gone'));
        await makeService().execute(taskRun);

        expect(memoryFacts.recall).toHaveBeenCalledWith({ agent, query: taskRun.immediateInput });
    });

    it('writes counts and ids to the run log, never what a fact says', async () => {
        await makeService().execute(taskRun);

        const rows = factRows();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            level: 'INFO',
            metadata: { status: 'injected', pinned: 1, matched: 0, factIds: ['fact-1'] },
        });
        expect(JSON.stringify(rows)).not.toContain('euros');
    });

    it('reads no fact when recall is off for the Agent', async () => {
        agent = makeAgent({ memoryRecallEnabled: false });
        const result = await makeService().execute(taskRun);

        expect(memoryFacts.recall).not.toHaveBeenCalled();
        expect(result.prompt?.systemMessage).not.toContain('<memory_facts>');
    });

    it('goes on without facts and warns when they cannot be read', async () => {
        memoryFacts.recall.mockResolvedValue({
            ...RECALLED,
            status: 'failed',
            block: '',
            factIds: [],
            matching: 'timeout',
            reason: 'reading the memory facts took too long',
        });
        const result = await makeService().execute(taskRun);

        expect(result.status).not.toBe('dispatch-failed');
        expect(result.prompt?.systemMessage).not.toContain('<memory_facts>');
        expect(factRows()[0].level).toBe('WARN');
        expect(memoryFacts.countUse).not.toHaveBeenCalled();
    });

    it('counts a run once when its quality gate makes it start again', async () => {
        runs.findById.mockResolvedValue({ gateAttempts: 1 });
        const result = await makeService().execute(taskRun);

        expect(result.prompt?.systemMessage).toContain('<memory_facts>');
        expect(memoryFacts.countUse).not.toHaveBeenCalled();
    });
});
