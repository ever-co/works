import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getApprovalAction: vi.fn() }));

vi.mock('@/app/actions/dashboard/agent-approvals', () => ({
    getApprovalAction: mocks.getApprovalAction,
}));

import { useHeldAction } from './use-held-action';

const RUNNING = {
    id: 'p1',
    status: 'approved',
    decidedVia: 'user',
    executionState: 'executing',
    payload: { kind: 'held-tool-call', tool: 'sendEmail', args: { subject: 'Offer for March' } },
};
const DONE = { ...RUNNING, executionState: 'executed' };

/** Second by second: React sets the next timer only once the answer before it is drawn. */
async function passes(seconds: number) {
    for (let second = 0; second < seconds; second += 1) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1_000);
        });
    }
}

beforeEach(() => {
    vi.useFakeTimers();
    mocks.getApprovalAction.mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

it('goes on asking after a minute, less often, until the action is done', async () => {
    mocks.getApprovalAction.mockResolvedValue(RUNNING);
    const { result } = renderHook(() => useHeldAction('p1'));
    await passes(62);
    const asked = mocks.getApprovalAction.mock.calls.length;
    expect(asked).toBe(21);
    mocks.getApprovalAction.mockResolvedValue(DONE);

    await passes(30);

    expect(mocks.getApprovalAction).toHaveBeenCalledTimes(asked + 1);
    expect(result.current.proposal?.executionState).toBe('executed');
});

it('goes on asking after an answer that did not come', async () => {
    mocks.getApprovalAction
        .mockResolvedValueOnce(RUNNING)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(DONE);
    const { result } = renderHook(() => useHeldAction('p1'));

    await passes(7);

    expect(result.current.proposal?.executionState).toBe('executed');
});
