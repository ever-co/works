import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { AGENT_STATUS_POLL_INTERVAL_MS, type AgentIdentityDto } from '@ever-works/contracts';
import { useAgentIdentityPolling } from './use-agent-identity-polling';

const getAgentIdentityAction = vi.fn();
vi.mock('@/app/actions/agents', () => ({
    getAgentIdentityAction: (...args: unknown[]) => getAgentIdentityAction(...args),
}));

function identityOf(reason: AgentIdentityDto['status']['reason']): AgentIdentityDto {
    return {
        agent: {
            id: 'a1',
            name: 'Nora',
            slug: 'nora',
            title: null,
            status: 'active',
            avatarMode: 'initials',
            avatarIcon: null,
        },
        status: { agentId: 'a1', reason, inFlightCount: 0, heldCount: 0 },
        level: { value: null, driftCount: 0, readiness: null },
        notesPreview: null,
        personalityPreview: null,
        workingOn: null,
        nextRunAt: null,
    };
}

function setVisibility(value: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
}

const nextTick = () => act(() => vi.advanceTimersByTimeAsync(AGENT_STATUS_POLL_INTERVAL_MS));

describe('useAgentIdentityPolling', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        getAgentIdentityAction.mockReset().mockResolvedValue(identityOf('working'));
        setVisibility('visible');
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('shows what the next read says', async () => {
        const { result } = renderHook(() => useAgentIdentityPolling(INITIAL));
        expect(result.current.identity.status.reason).toBe('idle');

        await nextTick();

        expect(result.current.identity.status.reason).toBe('working');
        expect(result.current.staleSince).toBeNull();
    });

    it('keeps the last known state when a read fails, and says since when', async () => {
        getAgentIdentityAction.mockResolvedValue(null);
        const { result } = renderHook(() => useAgentIdentityPolling(INITIAL));

        await nextTick();

        expect(result.current.identity.status.reason).toBe('idle');
        expect(result.current.staleSince).toEqual(expect.any(Number));
    });

    it('reads nothing while the tab is hidden, and at once when it comes back', async () => {
        renderHook(() => useAgentIdentityPolling(INITIAL));

        act(() => setVisibility('hidden'));
        await nextTick();
        expect(getAgentIdentityAction).not.toHaveBeenCalled();

        await act(async () => setVisibility('visible'));
        expect(getAgentIdentityAction).toHaveBeenCalledTimes(1);
    });

    it('ignores a read that started before the one on screen', async () => {
        const slow = Promise.withResolvers<AgentIdentityDto>();
        getAgentIdentityAction.mockReturnValueOnce(slow.promise);
        const { result } = renderHook(() => useAgentIdentityPolling(INITIAL));

        await act(async () => {
            const beforeThePause = result.current.refresh();
            getAgentIdentityAction.mockResolvedValue(identityOf('pausedByYou'));
            await result.current.refresh();
            slow.resolve(identityOf('working'));
            await beforeThePause;
        });

        expect(result.current.identity.status.reason).toBe('pausedByYou');
    });
});

const INITIAL = identityOf('idle');
