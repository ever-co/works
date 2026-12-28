import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { AGENT_STATUS_POLL_INTERVAL_MS, type AgentStatusDto } from '@ever-works/contracts';
import { useAgentStatusPolling } from './use-agent-status-polling';

const getAgentStatusesAction = vi.fn();
vi.mock('@/app/actions/agents', () => ({
    getAgentStatusesAction: (...args: unknown[]) => getAgentStatusesAction(...args),
}));

const statusOf = (agentId: string, reason: AgentStatusDto['reason']): AgentStatusDto => ({
    agentId,
    reason,
    inFlightCount: 0,
    heldCount: 0,
});

function setVisibility(value: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const nextTick = () => act(() => vi.advanceTimersByTimeAsync(AGENT_STATUS_POLL_INTERVAL_MS));

describe('useAgentStatusPolling', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setVisibility('visible');
        getAgentStatusesAction
            .mockReset()
            .mockResolvedValue([statusOf('a1', 'idle'), statusOf('a2', 'pausedByYou')]);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('asks once for the whole list, not once per Agent', async () => {
        const { result } = renderHook(() => useAgentStatusPolling(['a1', 'a2', 'someone-elses']));
        expect(result.current.isLoading).toBe(true);

        await settle();

        expect(getAgentStatusesAction).toHaveBeenCalledTimes(1);
        expect(getAgentStatusesAction).toHaveBeenCalledWith(['a1', 'a2', 'someone-elses']);
        expect(result.current.isLoading).toBe(false);
        expect(result.current.statuses.get('a2')?.reason).toBe('pausedByYou');
        expect(result.current.statuses.has('someone-elses')).toBe(false);
    });

    it('keeps the last known statuses when a read fails', async () => {
        const { result } = renderHook(() => useAgentStatusPolling(['a1', 'a2']));
        await settle();
        getAgentStatusesAction.mockResolvedValue(null);

        await nextTick();

        expect(getAgentStatusesAction).toHaveBeenCalledTimes(2);
        expect(result.current.statuses.get('a1')?.reason).toBe('idle');
    });

    it('reads nothing while the tab is hidden, and at once when it comes back', async () => {
        renderHook(() => useAgentStatusPolling(['a1']));
        await settle();

        act(() => setVisibility('hidden'));
        await nextTick();
        expect(getAgentStatusesAction).toHaveBeenCalledTimes(1);

        await act(async () => setVisibility('visible'));
        expect(getAgentStatusesAction).toHaveBeenCalledTimes(2);
    });

    it('asks for nothing when the list is empty', async () => {
        const { result } = renderHook(() => useAgentStatusPolling([]));

        await nextTick();

        expect(getAgentStatusesAction).not.toHaveBeenCalled();
        expect(result.current.isLoading).toBe(false);
    });
});
