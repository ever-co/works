import { beforeEach, describe, expect, it, vi } from 'vitest';

const listAgents = vi.fn();
vi.mock('@/lib/api/agents', () => ({
    agentsAPI: { list: (...args: unknown[]) => listAgents(...args) },
}));
const listOrganizationPeople = vi.fn();
vi.mock('@/lib/api/task-people', () => ({
    taskPeopleAPI: {
        listOrganizationPeople: (...args: unknown[]) => listOrganizationPeople(...args),
    },
}));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError: class extends Error {} }));
vi.mock('@/lib/auth', () => ({
    getAuthFromCookie: async () => ({ id: 'marie', username: 'Marie', email: 'marie@example.com' }),
}));

import { listPeopleToAddAction } from './task-people';

const agent = (number: number) => ({
    id: `agent-${number}`,
    name: `Agent ${number}`,
    title: null,
    status: number === 1 ? 'archived' : 'active',
});

/** Answers like the API: at most `limit` Agents, from `offset` on. */
function givenAgents(total: number) {
    const all = Array.from({ length: total }, (_, index) => agent(index + 1));
    listAgents.mockImplementation(async ({ limit, offset = 0 }) => ({
        data: all.slice(offset, offset + limit),
        meta: { total, limit, offset },
    }));
}

describe('listPeopleToAddAction', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('offers every Agent, also when the API answers them in several pages', async () => {
        givenAgents(450);

        const answer = await listPeopleToAddAction(null);

        const people = answer.ok ? answer.people : [];
        const ids = people.map((person) => person.id);
        expect(ids[0]).toBe('marie');
        expect(ids).toHaveLength(450);
        expect(ids).toContain('agent-450');
        expect(ids).not.toContain('agent-1');
        expect(listAgents).toHaveBeenCalledTimes(3);
    });

    it('offers the people of the Organization, and asks once for a few Agents', async () => {
        givenAgents(2);
        listOrganizationPeople.mockResolvedValue([
            {
                id: 'omar',
                username: 'omar-haddad',
                displayName: 'Omar Haddad',
                email: 'omar@example.com',
                avatar: null,
            },
            { id: 'lena', username: 'lena', displayName: null, email: null, avatar: null },
        ]);

        await expect(listPeopleToAddAction('org-1')).resolves.toEqual({
            ok: true,
            people: [
                {
                    type: 'user',
                    id: 'omar',
                    name: 'Omar Haddad',
                    detail: 'omar@example.com',
                    username: 'omar-haddad',
                },
                { type: 'user', id: 'lena', name: 'lena', detail: null, username: 'lena' },
                { type: 'agent', id: 'agent-2', name: 'Agent 2', detail: null },
            ],
        });
        expect(listAgents).toHaveBeenCalledTimes(1);
    });

    it('says that the list did not load rather than answering a shorter one', async () => {
        givenAgents(450);
        listOrganizationPeople.mockRejectedValue(new Error('down'));

        await expect(listPeopleToAddAction('org-1')).resolves.toEqual({ ok: false });
    });
});
