import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, getAuth } = vi.hoisted(() => ({
    api: { list: vi.fn(), lookup: vi.fn() },
    getAuth: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
    redirect: (path: string) => {
        throw new Error(`NEXT_REDIRECT:${path}`);
    },
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: () => getAuth() }));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: api }));

import { findAgentOptionAction, listAgentOptionsAction } from './agents';

const ATLAS = { id: 'a1', name: 'Atlas', slug: 'atlas', status: 'active' };

describe('the options of an Agent picker', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        getAuth.mockResolvedValue({ id: 'u1' });
        api.list.mockResolvedValue({ data: [{ ...ATLAS, instructions: 'private' }] });
    });

    it('passes a search on, and sends none when nothing was typed', async () => {
        await expect(listAgentOptionsAction(100, 'atl')).resolves.toEqual([ATLAS]);
        expect(api.list).toHaveBeenLastCalledWith({ limit: 100, search: 'atl' });

        await listAgentOptionsAction();
        expect(api.list).toHaveBeenLastCalledWith({ limit: 100 });

        await listAgentOptionsAction(5000);
        expect(api.list).toHaveBeenLastCalledWith({ limit: 101 });
    });

    it('answers one Agent with the fields a picker shows, or nothing', async () => {
        api.lookup.mockResolvedValueOnce({
            status: 'found',
            agent: { ...ATLAS, instructions: 'private' },
        });
        await expect(findAgentOptionAction('a1')).resolves.toEqual(ATLAS);

        api.lookup.mockResolvedValueOnce({ status: 'missing' });
        await expect(findAgentOptionAction('gone')).resolves.toBeNull();
    });

    it('sends a visitor without a session to the sign-in page', async () => {
        getAuth.mockResolvedValue(null);
        await expect(findAgentOptionAction('a1')).rejects.toThrow('NEXT_REDIRECT');
        expect(api.lookup).not.toHaveBeenCalled();
    });
});
