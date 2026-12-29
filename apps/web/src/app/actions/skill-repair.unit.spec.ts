import { revalidatePath } from 'next/cache';
import { beforeEach, expect, it, vi } from 'vitest';

const { repair } = vi.hoisted(() => ({ repair: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn() }));
vi.mock('@/lib/api/skills', () => ({ skillsAPI: { repair } }));

import { ApiResponseError } from '@/lib/api/server-api';
import { repairSkillAction } from './skills';

const OPEN_REPAIR = {
    taskId: 'task-1',
    taskSlug: 'T-1',
    agentId: 'agent-1',
    agentName: 'Wren',
    openedAt: '2026-12-28T11:00:00.000Z',
    openedById: 'user-1',
};

function refusal(status: number, code?: string, details?: Record<string, unknown>) {
    return new ApiResponseError('Refused', status, code, details);
}

beforeEach(() => {
    repair.mockReset();
    vi.mocked(revalidatePath).mockReset();
});

it('gives back the repair and has the pages of the Skill read again', async () => {
    const answer = { action: 'unmute', unmutedCount: 1 };
    repair.mockResolvedValue(answer);

    const result = await repairSkillAction('skill-1', { action: 'unmute' });

    expect(result).toEqual({ success: true, repair: answer });
    expect(revalidatePath).toHaveBeenCalledWith('/skills/skill-1');
});

it.each([
    [409, 'bindingExists', 'alreadyAttached'],
    [422, 'nothingToRepair', 'nothingToRepair'],
    [403, undefined, 'notAllowed'],
    [404, undefined, 'notFound'],
    [429, undefined, 'tooMany'],
])('gives back the refusal %i %s as "%s"', async (status, code, reason) => {
    repair.mockRejectedValue(refusal(status, code));

    const result = await repairSkillAction('skill-1', { action: 'unmute' });

    expect(result).toEqual({ success: false, reason });
});

it('gives back the repair that is open already', async () => {
    repair.mockRejectedValue(refusal(409, 'repairInProgress', OPEN_REPAIR));

    const result = await repairSkillAction('skill-1', { action: 'delegate', agentId: 'agent-1' });

    expect(result).toEqual({
        success: false,
        reason: 'repairInProgress',
        openRepair: OPEN_REPAIR,
    });
});

it('throws every other error on', async () => {
    const error = refusal(500);
    repair.mockRejectedValue(error);

    await expect(repairSkillAction('skill-1', { action: 'unmute' })).rejects.toBe(error);
});
