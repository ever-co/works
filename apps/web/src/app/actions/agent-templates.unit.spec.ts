import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createFromTemplate, revalidatePath } = vi.hoisted(() => ({
    createFromTemplate: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'u1' }) }));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: { createFromTemplate } }));
// The real one is `server-only`; same stand-in as the sibling action specs.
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

import { ApiResponseError } from '@/lib/api/server-api';
import { createReadyMadeAgentAction } from './agent-templates';

describe('createReadyMadeAgentAction', () => {
    beforeEach(() => {
        createFromTemplate.mockReset();
        revalidatePath.mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('returns the new Agent and refreshes the list', async () => {
        createFromTemplate.mockResolvedValue({ id: 'a1' });

        await expect(createReadyMadeAgentAction('content-marketer')).resolves.toEqual({
            success: true,
            agentId: 'a1',
        });
        expect(createFromTemplate).toHaveBeenCalledWith('content-marketer');
        expect(revalidatePath).toHaveBeenCalledWith('/agents');
    });

    it('says that the name is taken only when the API answers so', async () => {
        createFromTemplate.mockRejectedValueOnce(new ApiResponseError('Conflict', 409));
        await expect(createReadyMadeAgentAction('content-marketer')).resolves.toEqual({
            success: false,
            reason: 'nameTaken',
        });

        createFromTemplate.mockRejectedValueOnce(new ApiResponseError('Failed', 500));
        await expect(createReadyMadeAgentAction('content-marketer')).resolves.toEqual({
            success: false,
            reason: 'createFailed',
        });
    });
});
