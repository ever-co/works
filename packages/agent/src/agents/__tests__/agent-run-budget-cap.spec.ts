import { AgentRunService, type AgentRunContext } from '../agent-run.service';
import { PromptAssemblerService } from '../prompt-assembler.service';
import {
    AgentIdleBehavior,
    AgentScope,
    AgentStatus,
    type Agent,
} from '../../entities/agent.entity';
import type { AgentAiDispatchResult } from '../agent-ai-dispatch-facade';

/** The spend cap of ONE run (`agent_runs.budgetCapCents`), asked before every model call. */
const agent = {
    id: 'a1',
    userId: 'u1',
    scope: AgentScope.TENANT,
    workId: null,
    name: 'Builder',
    slug: 'builder',
    modelId: 'some-model',
    maxSkillContextTokens: 4000,
    status: AgentStatus.ACTIVE,
    permissions: {},
    idleBehavior: AgentIdleBehavior.PROPOSE,
    soulMd: '# Who I am\nA builder.',
} as unknown as Agent;

const callsATool: AgentAiDispatchResult = {
    text: 'Working on it.',
    toolCalls: [{ id: 'c1', name: 'noSuchTool', args: {} }],
    finishReason: 'tool_calls',
    usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    model: 'some-model',
};
const answers: AgentAiDispatchResult = { ...callsATool, toolCalls: [], finishReason: 'stop' };

describe('AgentRunService: the spend cap of one run', () => {
    const context: AgentRunContext = {
        runId: 'r1',
        agentId: 'a1',
        userId: 'u1',
        kind: 'task',
        taskId: 't1',
        budgetCapCents: 500,
    };
    let runs: Record<string, jest.Mock>;
    let ai: { dispatch: jest.Mock };
    let chatBackPoster: { postReply: jest.Mock };
    let usage: { getRunCostByPlugin: jest.Mock };

    beforeEach(() => {
        runs = {
            findByAgent: jest.fn().mockResolvedValue([]),
            findById: jest.fn().mockResolvedValue({ status: 'running' }),
            markFailed: jest.fn().mockResolvedValue(undefined),
            markCompleted: jest.fn().mockResolvedValue(undefined),
            setAwaitingInput: jest.fn().mockResolvedValue(undefined),
            takeSteeringSignals: jest
                .fn()
                .mockResolvedValue({ pendingInput: [], interruptRequested: false }),
        };
        ai = { dispatch: jest.fn().mockResolvedValue(callsATool) };
        chatBackPoster = { postReply: jest.fn().mockResolvedValue({ messageId: 'm1' }) };
        usage = { getRunCostByPlugin: jest.fn() };
    });

    function service(): AgentRunService {
        return new AgentRunService(
            { findById: jest.fn().mockResolvedValue(agent) } as never,
            runs as never,
            { append: jest.fn().mockResolvedValue(undefined) } as never,
            { findByAgentId: jest.fn().mockResolvedValue(null) } as never,
            new PromptAssemblerService(),
            { resolveActive: jest.fn().mockResolvedValue([]) } as never,
            { log: jest.fn().mockResolvedValue(undefined) } as never,
            chatBackPoster as never,
            undefined,
            undefined,
            ai as never,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            usage as never,
        );
    }

    it('stops before the next model call once the cap is spent, and waits for a person', async () => {
        usage.getRunCostByPlugin.mockResolvedValueOnce([]).mockResolvedValue([
            { pluginId: 'one', costCents: 320 },
            { pluginId: 'two', costCents: 180 },
        ]);

        const result = await service().execute(context);

        expect(ai.dispatch).toHaveBeenCalledTimes(1);
        expect(result.status).toBe('run-budget-reached');
        expect(result.toolLoopIterations).toBe(1);
        expect(runs.markFailed).not.toHaveBeenCalled();
        expect(runs.markCompleted).toHaveBeenCalledWith(
            'r1',
            'Stopped at the cap of $5.00 for one run.',
        );
        expect(runs.setAwaitingInput).toHaveBeenCalledWith('r1', true);
    });

    it('answers a chat message instead of leaving it without a reply', async () => {
        usage.getRunCostByPlugin.mockResolvedValue([{ pluginId: 'one', costCents: 500 }]);

        await service().execute({ ...context, kind: 'chat', chatMessageId: 'm0' });

        expect(chatBackPoster.postReply).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.stringContaining('Stopped at the cap of $5.00 for one run.'),
            }),
        );
        expect(runs.setAwaitingInput).not.toHaveBeenCalled();
    });

    it('goes on when the spend cannot be read', async () => {
        usage.getRunCostByPlugin.mockRejectedValue(new Error('db down'));
        ai.dispatch.mockResolvedValueOnce(callsATool).mockResolvedValue(answers);

        const result = await service().execute(context);

        expect(result.status).toBe('dispatched');
        expect(ai.dispatch).toHaveBeenCalledTimes(2);
    });

    it('reads no spend for a run without a cap', async () => {
        ai.dispatch.mockResolvedValue(answers);

        const result = await service().execute({ ...context, budgetCapCents: null });

        expect(result.status).toBe('dispatched');
        expect(usage.getRunCostByPlugin).not.toHaveBeenCalled();
    });
});
