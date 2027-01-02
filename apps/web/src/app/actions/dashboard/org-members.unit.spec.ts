import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invite } = vi.hoisted(() => ({ invite: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api/server-api', () => {
    class ApiResponseError extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
            readonly code?: string,
            readonly details?: Record<string, unknown>,
        ) {
            super(message);
        }
    }
    return { ApiResponseError };
});
vi.mock('@/lib/api/org-members', () => ({ orgMembersAPI: { invite } }));

import { ApiResponseError } from '@/lib/api/server-api';
import { inviteToOrganizationAction } from './org-members';

const SEAT_LIMIT_BODY = {
    statusCode: 402,
    error: 'SeatLimitExceeded',
    message: 'Seat limit reached (3 of 3 in use).',
};

async function codeOfRefusal(error: unknown) {
    invite.mockRejectedValueOnce(error);
    const result = await inviteToOrganizationAction('o-1', 'new.member@example.com');
    if (result.status === 'sent') throw new Error('Expected the invitation to be refused.');
    return result.code;
}

describe('inviteToOrganizationAction refusals', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('names a full seat allowance by its status and error name', async () => {
        const refusal = new ApiResponseError(
            SEAT_LIMIT_BODY.message,
            402,
            undefined,
            SEAT_LIMIT_BODY,
        );
        await expect(codeOfRefusal(refusal)).resolves.toBe('seat_limit_reached');
    });

    it('keeps another 402 unknown', async () => {
        const refusal = new ApiResponseError('Out of credits.', 402, undefined, {
            statusCode: 402,
            error: 'InsufficientCredits',
        });
        await expect(codeOfRefusal(refusal)).resolves.toBe('unknown');
    });

    it('names a refusal to a member who is not an admin', async () => {
        const refusal = new ApiResponseError(
            'Only an organization admin can change this.',
            403,
            undefined,
            { statusCode: 403, error: 'Forbidden' },
        );
        await expect(codeOfRefusal(refusal)).resolves.toBe('forbidden');
    });

    it('still reads a code the API puts in the message', async () => {
        const refusal = new ApiResponseError('invitation_already_pending', 409);
        await expect(codeOfRefusal(refusal)).resolves.toBe('invitation_already_pending');
    });

    it('keeps an error that is no API answer unknown', async () => {
        await expect(codeOfRefusal(new Error('fetch failed'))).resolves.toBe('unknown');
    });
});
