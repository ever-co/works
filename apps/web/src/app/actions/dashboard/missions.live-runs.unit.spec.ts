import { beforeEach, describe, expect, it, vi } from 'vitest';

const { open, list, getAuth } = vi.hoisted(() => ({
    open: vi.fn(),
    list: vi.fn(),
    getAuth: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
    redirect: (path: string) => {
        throw new Error(`NEXT_REDIRECT:${path}`);
    },
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: () => getAuth() }));
vi.mock('@/lib/api/missions', () => ({ missionsAPI: {} }));
vi.mock('@/lib/api/tasks', () => ({ tasksAPI: {} }));
vi.mock('@/lib/api/runs', () => ({ runsAPI: { open } }));
vi.mock('@/lib/api/work-proposals', () => ({ workProposalsAPI: { list } }));

import { getMissionLiveRunsAction } from './missions';

function ideas(count: number) {
    return Array.from({ length: count }, (_, index) => ({
        id: `idea-${index}`,
        title: `Idea ${index}`,
        status: 'queued',
        description: 'Not shown in the box',
    }));
}

describe('getMissionLiveRunsAction', () => {
    beforeEach(() => {
        open.mockReset().mockResolvedValue({ rows: [], total: 0, limit: 10 });
        list.mockReset();
        getAuth.mockReset().mockResolvedValue({ id: 'u1' });
    });

    it('lists ten Ideas and says that there are others', async () => {
        list.mockResolvedValue(ideas(11));

        const live = await getMissionLiveRunsAction('m1');

        expect(list).toHaveBeenCalledWith(['building', 'queued'], { missionId: 'm1', limit: 11 });
        expect(live.ideas).toHaveLength(10);
        expect(live.ideas[0]).toEqual({ id: 'idea-0', title: 'Idea 0', status: 'queued' });
        expect(live.hasMoreIdeas).toBe(true);
    });

    it('says nothing about others when exactly ten Ideas are going on', async () => {
        list.mockResolvedValue(ideas(10));

        const live = await getMissionLiveRunsAction('m1');

        expect(live.ideas).toHaveLength(10);
        expect(live.hasMoreIdeas).toBe(false);
    });

    it('redirects an unauthenticated caller before any request', async () => {
        getAuth.mockResolvedValue(null);

        await expect(getMissionLiveRunsAction('m1')).rejects.toThrow('NEXT_REDIRECT');
        expect(open).not.toHaveBeenCalled();
        expect(list).not.toHaveBeenCalled();
    });
});
