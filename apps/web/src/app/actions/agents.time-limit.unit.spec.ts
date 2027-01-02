import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get, update, getAuthFromCookie } = vi.hoisted(() => ({
    get: vi.fn(),
    update: vi.fn(),
    getAuthFromCookie: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie }));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: { get, update } }));

import { getAgentTimeLimitAction, raiseAgentTimeLimitAction } from './agents';

const AGENT = {
    id: 'agent-1',
    userId: 'marie',
    maxRunDurationSeconds: null as number | null,
    runTimeLimitDefaults: { scheduledSeconds: 1800, taskSeconds: 3600 },
};

describe('the time limit actions', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getAuthFromCookie.mockResolvedValue({ id: 'marie' });
        get.mockResolvedValue(AGENT);
        update.mockResolvedValue(AGENT);
    });

    it('lets only the owner of the Agent edit it', async () => {
        await expect(getAgentTimeLimitAction('agent-1')).resolves.toMatchObject({ canEdit: true });

        getAuthFromCookie.mockResolvedValue({ id: 'igor' });
        await expect(getAgentTimeLimitAction('agent-1')).resolves.toMatchObject({ canEdit: false });
    });

    it('raises the limit that is in force', async () => {
        await expect(raiseAgentTimeLimitAction('agent-1', 'task', 7200)).resolves.toEqual({
            status: 'raised',
            seconds: 7200,
        });
        expect(update).toHaveBeenCalledWith('agent-1', { maxRunDurationSeconds: 7200 });
    });

    it('never lowers a limit somebody raised in the meantime', async () => {
        get.mockResolvedValue({ ...AGENT, maxRunDurationSeconds: 14_400 });

        await expect(raiseAgentTimeLimitAction('agent-1', 'task', 7200)).resolves.toEqual({
            status: 'unchanged',
            seconds: 14_400,
        });
        expect(update).not.toHaveBeenCalled();
    });

    it.each([
        ['the Agent cannot be read', () => get.mockResolvedValue(null)],
        ['the server refuses the change', () => update.mockRejectedValue(new Error('404'))],
    ])('answers failed when %s', async (_case, prepare) => {
        prepare();

        await expect(raiseAgentTimeLimitAction('agent-1', 'task', 7200)).resolves.toEqual({
            status: 'failed',
        });
    });
});
