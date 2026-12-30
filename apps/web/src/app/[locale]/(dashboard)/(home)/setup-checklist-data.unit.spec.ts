import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_BLOCK_BUDGET_MS } from '@ever-works/contracts';

const { serverFetch } = vi.hoisted(() => ({ serverFetch: vi.fn() }));
vi.mock('@/lib/api/server-api', () => ({ serverFetch, serverMutation: vi.fn() }));

import { getSetupChecklist } from './setup-checklist-data';

beforeEach(() => {
    serverFetch.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('getSetupChecklist', () => {
    it('answers with what the API says', async () => {
        serverFetch.mockResolvedValueOnce({ doneCount: 2 });
        await expect(getSetupChecklist()).resolves.toEqual({ doneCount: 2 });
        expect(serverFetch).toHaveBeenCalledWith('/onboarding/checklist');
    });

    it('answers undefined when the read fails, so the card tries again and can say so', async () => {
        serverFetch.mockRejectedValueOnce(new Error('503'));
        await expect(getSetupChecklist()).resolves.toBeUndefined();
    });

    it('answers undefined when the API is slow, so the card asks itself', async () => {
        vi.useFakeTimers();
        serverFetch.mockReturnValueOnce(new Promise(() => undefined));
        const slow = getSetupChecklist();
        await vi.advanceTimersByTimeAsync(HOME_BLOCK_BUDGET_MS);
        await expect(slow).resolves.toBeUndefined();
    });
});
