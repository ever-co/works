import type { AgentRunTerminalEvent } from '../../database/agent-run-terminal.event';
import type { AgentRunRepository } from '../../database/repositories/agent-run.repository';
import type { AgentRepository } from '../../database/repositories/agent.repository';
import type { NotificationService } from '../../notifications/notification.service';
import { AgentRunFinishedListener } from '../agent-run-finished.listener';

describe('AgentRunFinishedListener', () => {
    const ended = (overrides: Partial<AgentRunTerminalEvent> = {}): AgentRunTerminalEvent => ({
        runId: 'run-1',
        agentId: 'agent-1',
        status: 'completed',
        finishedAt: new Date(),
        attentionReason: null,
        queuedReason: null,
        ...overrides,
    });

    function build(triggerKind = 'task', awaitingInput = false) {
        const notifyAgentRunFinished = jest.fn().mockResolvedValue(undefined);
        const run = {
            id: 'run-1',
            agentId: 'agent-1',
            userId: 'user-1',
            taskId: triggerKind === 'task' ? 'task-1' : null,
            triggerKind,
            awaitingInput,
        };
        const runs = { findById: jest.fn().mockResolvedValue(run) };
        const agents = { findById: jest.fn().mockResolvedValue({ id: 'agent-1', name: 'Nova' }) };
        const listener = new AgentRunFinishedListener(
            runs as unknown as AgentRunRepository,
            agents as unknown as AgentRepository,
            { notifyAgentRunFinished } as unknown as NotificationService,
        );
        return { listener, runs, notifyAgentRunFinished };
    }

    it('tells the person whose Agent finished a run', async () => {
        const { listener, notifyAgentRunFinished } = build('heartbeat');

        await listener.tellFinished(ended());

        expect(notifyAgentRunFinished.mock.calls).toEqual([
            [{ userId: 'user-1', runId: 'run-1', agentName: 'Nova' }],
        ]);
    });

    it.each([
        ['failed', ended({ status: 'failed' })],
        ['cancelled', ended({ status: 'cancelled' })],
        ['parked half-way', ended({ attentionReason: 'stale-parked' })],
    ])('says nothing about a run that %s', async (_name, event) => {
        const { listener, runs, notifyAgentRunFinished } = build();

        await listener.tellFinished(event);

        expect(runs.findById).not.toHaveBeenCalled();
        expect(notifyAgentRunFinished).not.toHaveBeenCalled();
    });

    it('says nothing about a run that ended with a question', async () => {
        const { listener, notifyAgentRunFinished } = build('heartbeat', true);

        await listener.tellFinished(ended());

        expect(notifyAgentRunFinished).not.toHaveBeenCalled();
    });

    it.each(['chat', 'conversation', 'session', 'task'])(
        'leaves a %s run to the place where the person sees it',
        async (triggerKind) => {
            const { listener, notifyAgentRunFinished } = build(triggerKind);

            await listener.tellFinished(ended());

            expect(notifyAgentRunFinished).not.toHaveBeenCalled();
        },
    );

    it('never fails the write that ended the run', async () => {
        const { listener, runs } = build();
        runs.findById.mockRejectedValue(new Error('no database'));
        jest.spyOn(listener['logger'], 'warn').mockImplementation(() => undefined);

        await expect(listener.tellFinished(ended())).resolves.toBeUndefined();
    });
});
