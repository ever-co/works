import type { AgentRun } from '../../entities/agent-run.entity';
import { agentReviewRunScope } from '../task-agent-review';
import { UnreadRunMessagesService } from '../unread-run-messages.service';

/** A finished run whose owner wrote to it while its checks ran. */
function finishedRun(overrides: Partial<AgentRun> = {}): AgentRun {
    return {
        id: 'run-1',
        userId: 'owner-1',
        agentId: 'agent-1',
        taskId: 'task-1',
        status: 'completed',
        awaitingInput: false,
        interruptRequested: false,
        runnerKind: null,
        delegationScope: null,
        pendingInput: ['Please use the blue logo.'],
        ...overrides,
    } as AgentRun;
}

function build(run: AgentRun | null) {
    const runs = {
        findById: jest.fn().mockResolvedValue(run),
        seedResumeContext: jest.fn().mockResolvedValue(undefined),
    };
    const steering = { steer: jest.fn(), resumeRun: jest.fn().mockResolvedValue({}) };
    const service = new UnreadRunMessagesService(runs as never, steering as never);
    return { service, runs, steering };
}

describe('UnreadRunMessagesService', () => {
    it('starts the next run with what the finished run did not read', async () => {
        const { service, runs, steering } = build(finishedRun());

        await service.passOn('run-1');

        expect(steering.resumeRun).toHaveBeenCalledWith({
            runId: 'run-1',
            userId: 'owner-1',
            allowCompleted: true,
        });
        expect(runs.seedResumeContext).toHaveBeenCalledWith('run-1', { pendingInput: null });
    });

    it.each([
        ['read everything', { pendingInput: null }],
        ['was stopped by a person', { interruptRequested: true }],
        ['waits for a decision', { awaitingInput: true }],
        ['did not end well', { status: 'failed' }],
        ['ran on a computer of its own', { runnerKind: 'fleet-node:codex' }],
        ['was a review', { delegationScope: agentReviewRunScope() }],
    ] as [string, Partial<AgentRun>][])('starts nothing after a run that %s', async (_, run) => {
        const { service, runs, steering } = build(finishedRun(run));

        await service.passOn('run-1');

        expect(steering.resumeRun).not.toHaveBeenCalled();
        expect(runs.seedResumeContext).not.toHaveBeenCalled();
    });

    it('keeps the messages on the run when no next run could start', async () => {
        const { service, runs, steering } = build(finishedRun());
        steering.resumeRun.mockRejectedValue(new Error('Resume could not be dispatched'));

        await expect(service.passOn('run-1')).resolves.toBeUndefined();

        expect(runs.seedResumeContext).not.toHaveBeenCalled();
    });
});
