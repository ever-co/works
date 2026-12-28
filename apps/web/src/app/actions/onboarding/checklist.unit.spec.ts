import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ serverFetch: vi.fn(), serverMutation: vi.fn() }));
vi.mock('@/lib/api/server-api', () => api);

import { getChecklist, showChecklist, skipMilestone } from './checklist';

const CHECKLIST = { doneCount: 1 };

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('setup checklist actions', () => {
    it('reads the checklist', async () => {
        api.serverFetch.mockResolvedValueOnce(CHECKLIST);
        await expect(getChecklist()).resolves.toEqual({ success: true, data: CHECKLIST });
    });

    it('sends the step that is not for this person, unwrapped', async () => {
        api.serverMutation.mockResolvedValueOnce(CHECKLIST);
        await skipMilestone('scheduleJob');
        expect(api.serverMutation).toHaveBeenCalledWith({
            endpoint: '/onboarding/checklist/skip',
            data: { milestone: 'scheduleJob' },
            method: 'POST',
            wrapInData: false,
        });
    });

    it('answers instead of throwing when the API is away', async () => {
        api.serverMutation.mockRejectedValueOnce(new Error('503'));
        await expect(showChecklist()).resolves.toMatchObject({ success: false });
    });
});
