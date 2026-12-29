import type { AgentRunTerminalEvent } from '../../database/agent-run-terminal.event';
import type { AgentRunRepository } from '../../database/repositories/agent-run.repository';
import type { AgentRepository } from '../../database/repositories/agent.repository';
import type { TaskRepository } from '../../database/repositories/task.repository';
import type { NotificationService } from '../../notifications/notification.service';
import { TaskStatus } from '../../entities/task.entity';
import { NOTIFICATION_TEXTS } from '../../notifications/notification-texts';
import { agentTaskFailureReason } from '../agent-task-failure-reason';
import { AgentTaskFailedListener } from '../agent-task-failed.listener';

describe('AgentTaskFailedListener', () => {
    const ended = (overrides: Partial<AgentRunTerminalEvent> = {}): AgentRunTerminalEvent => ({
        runId: 'run-1',
        agentId: 'agent-1',
        status: 'failed',
        finishedAt: new Date(),
        attentionReason: null,
        queuedReason: null,
        ...overrides,
    });

    function build(run: Record<string, unknown> = {}, taskStatus = TaskStatus.IN_PROGRESS) {
        const notifyAgentTaskFailed = jest.fn().mockResolvedValue(undefined);
        const runs = {
            findById: jest.fn().mockResolvedValue({
                id: 'run-1',
                agentId: 'agent-1',
                userId: 'user-1',
                taskId: 'task-1',
                triggerKind: 'task',
                errorMessage: 'Budget exceeded',
                ...run,
            }),
        };
        const agents = { findById: jest.fn().mockResolvedValue({ id: 'agent-1', name: 'Nova' }) };
        const task = { id: 'task-1', userId: 'owner-1', title: 'Fix login', status: taskStatus };
        const tasks = { findById: jest.fn().mockResolvedValue(task) };
        const listener = new AgentTaskFailedListener(
            runs as unknown as AgentRunRepository,
            agents as unknown as AgentRepository,
            tasks as unknown as TaskRepository,
            { notifyAgentTaskFailed } as unknown as NotificationService,
        );
        return { listener, runs, notifyAgentTaskFailed };
    }

    it('tells the owner of the Task once, with a reason in plain words', async () => {
        const { listener, notifyAgentTaskFailed } = build();

        await listener.tellFailed(ended());

        expect(notifyAgentTaskFailed.mock.calls).toEqual([
            [
                {
                    userId: 'owner-1',
                    taskId: 'task-1',
                    taskTitle: 'Fix login',
                    runId: 'run-1',
                    agentName: 'Nova',
                    reason: 'budgetUsedUp',
                },
            ],
        ]);
    });

    it.each(['completed', 'cancelled'] as const)('says nothing about a %s run', async (status) => {
        const { listener, runs, notifyAgentTaskFailed } = build();

        await listener.tellFailed(ended({ status }));

        expect(runs.findById).not.toHaveBeenCalled();
        expect(notifyAgentTaskFailed).not.toHaveBeenCalled();
    });

    it.each([
        ['an answer in the chat of the Task', { triggerKind: 'chat' }],
        ['a run without a Task', { taskId: null }],
        ['a run another Agent started', { delegationScope: { tools: [] } }],
        ['a run on a computer, which files an Inbox notice', { runnerKind: 'fleet-node:codex' }],
    ])('leaves %s alone', async (_name, run) => {
        const { listener, notifyAgentTaskFailed } = build(run);

        await listener.tellFailed(ended());

        expect(notifyAgentTaskFailed).not.toHaveBeenCalled();
    });

    it.each([TaskStatus.DONE, TaskStatus.CANCELLED])(
        'says nothing when the Task is %s already',
        async (status) => {
            const { listener, notifyAgentTaskFailed } = build({}, status);

            await listener.tellFailed(ended());

            expect(notifyAgentTaskFailed).not.toHaveBeenCalled();
        },
    );

    it('never fails the write that ended the run', async () => {
        const { listener, runs } = build();
        runs.findById.mockRejectedValue(new Error('no database'));
        jest.spyOn(listener['logger'], 'warn').mockImplementation(() => undefined);

        await expect(listener.tellFailed(ended())).resolves.toBeUndefined();
    });
});

describe('agentTaskFailureReason', () => {
    it.each([
        ['stuck-timeout: no heartbeat', 'the run gave no sign of life for too long'],
        ['dispatch-failed: queue closed', 'the run could not be started'],
        [
            'Workspace provisioning failed: disk is full',
            'its copy of the repository could not be prepared',
        ],
        ['429 rate_limit_error: slow down', 'the AI provider limits how often it can be asked'],
        ['Something odd at /srv/app/index.ts', 'the run ended with an error'],
        [null, 'the run ended with an error'],
    ])('answers a sentence of its own for %s', (errorMessage, reason) => {
        expect(NOTIFICATION_TEXTS.phrases[agentTaskFailureReason(errorMessage)]).toBe(reason);
    });
});
