import { resolveLadder } from '../trust-ladder';
import { SafetyReadinessService } from '../safety-readiness.service';

const ladder = resolveLadder([], { workspaceScopeId: 'org-1' });

function decision(over: Record<string, unknown>) {
    return {
        actionType: 'send_message',
        decidedAt: new Date(),
        decidedVia: 'user',
        executionState: 'not_required',
        ...over,
    };
}

describe('SafetyReadinessService', () => {
    it('counts what a person answered, not the actions that were dropped without an answer', async () => {
        const rows = [
            decision({ status: 'approved', executionState: 'executed' }),
            decision({ status: 'rejected', executionState: 'discarded' }),
            decision({ status: 'rejected', decidedVia: 'guardrail', executionState: 'expired' }),
            decision({ status: 'rejected', decidedVia: 'guardrail', executionState: 'discarded' }),
        ];
        const service = new SafetyReadinessService(
            { find: async () => rows } as never,
            { findInWindow: async () => [] } as never,
        );

        const readiness = await service.forWorkspace('u1', ladder);

        const messages = readiness.find((entry) => entry.answered > 0);
        expect(messages).toMatchObject({ answered: 2, approved: 1, rejected: 1 });
    });
});
