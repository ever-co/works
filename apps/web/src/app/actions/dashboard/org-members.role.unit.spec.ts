import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiResponseError } from '@/lib/api/server-api';
import { changeOrgMemberRoleAction } from './org-members';

const updateRole = vi.hoisted(() => vi.fn());

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class ApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
        ) {
            super(message);
        }
    },
}));
vi.mock('@/lib/api/org-members', () => ({ orgMembersAPI: { updateRole } }));

describe('changeOrgMemberRoleAction', () => {
    // In braces: a hook that returns a function has it called after each test.
    beforeEach(() => {
        updateRole.mockReset();
    });

    it('answers with the saved role', async () => {
        updateRole.mockResolvedValue({ role: 'admin' });

        expect(await changeOrgMemberRoleAction('org-1', 'tom', 'admin')).toEqual({
            status: 'saved',
            role: 'admin',
        });
        expect(updateRole).toHaveBeenCalledWith('org-1', 'tom', 'admin');
    });

    it.each([
        ['only_the_owner_changes_roles', 403, 'roleForbidden'],
        ['not_a_member', 400, 'roleMemberGone'],
        ['cannot_change_owner_role', 400, 'roleFailed'],
        ['Internal server error', 500, 'roleFailed'],
    ])('names the refusal %s', async (message, statusCode, code) => {
        updateRole.mockRejectedValue(new ApiResponseError(message, statusCode));

        expect(await changeOrgMemberRoleAction('org-1', 'tom', 'admin')).toEqual({
            status: 'error',
            code,
        });
    });

    it('says to try again when the API did not answer', async () => {
        updateRole.mockRejectedValue(new TypeError('fetch failed'));

        expect(await changeOrgMemberRoleAction('org-1', 'tom', 'admin')).toEqual({
            status: 'error',
            code: 'roleFailed',
        });
    });
});
