import { beforeEach, describe, expect, it, vi } from 'vitest';
import superjson from 'superjson';
import { WorkflowStepDelegationRunner } from '../workflow-step-delegation.runner';

/**
 * The start of a child run is one short call to the API, made once. The wait reads
 * the row of the run from the database.
 */
describe('WorkflowStepDelegationRunner', () => {
    const request = {
        delegationId: 'run-1:n2',
        parentAgentId: 'agent-1',
        depth: 0,
        objective: 'summarise',
        scope: { allowedTools: ['*'] },
    };
    const callRemote = vi.fn();
    const runs = { findById: vi.fn() };
    const runner = new WorkflowStepDelegationRunner({ callRemote } as never, runs as never);

    beforeEach(() => {
        callRemote.mockReset();
        runs.findById.mockReset();
    });

    it('starts the run in the API and reports its end from the row', async () => {
        callRemote.mockResolvedValue({
            started: { runId: 'r1', taskId: 't1', childAgentId: 'agent-1' },
        });
        runs.findById.mockResolvedValue({ id: 'r1', status: 'completed', summary: 'Done' });

        const result = await runner.run(request);

        expect(callRemote).toHaveBeenCalledTimes(1);
        expect(callRemote).toHaveBeenCalledWith(
            'SubAgentDelegationStarter',
            'start',
            superjson.serialize([request]),
        );
        expect(result).toMatchObject({ status: 'completed', output: 'Done', childRunId: 'r1' });
    });

    it('passes a refusal on without waiting', async () => {
        const ended = {
            delegationId: 'run-1:n2',
            status: 'failed',
            summary: 'could not create the child Task: no quota',
            output: null,
        };
        callRemote.mockResolvedValue({ ended });

        await expect(runner.run(request)).resolves.toEqual(ended);
        expect(runs.findById).not.toHaveBeenCalled();
    });
});
