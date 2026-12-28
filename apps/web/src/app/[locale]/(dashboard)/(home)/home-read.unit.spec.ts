import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { preferences, getHomeSummaryAction } = vi.hoisted(() => ({
    preferences: vi.fn(),
    getHomeSummaryAction: vi.fn(),
}));
vi.mock('@/lib/api/home', () => ({ homeAPI: { preferences } }));
vi.mock('@/app/actions/dashboard/home', () => ({ getHomeSummaryAction }));

import { readHome } from './home-read';

const SUMMARY = { computedAt: '2026-12-28T07:00:00.000Z' };

beforeEach(() => {
    preferences.mockReset();
    getHomeSummaryAction.mockReset().mockResolvedValue(SUMMARY);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('readHome', () => {
    it('does not load a hidden block, and still loads the counters', async () => {
        preferences.mockResolvedValue({ hiddenBlocks: ['needsYou', 'today'] });

        await expect(readHome('Europe/Berlin')).resolves.toEqual({
            hiddenBlocks: ['needsYou', 'today'],
            summary: SUMMARY,
        });
        expect(getHomeSummaryAction).toHaveBeenCalledWith(null, 'Europe/Berlin', [
            'glance',
            'thisWeek',
            'workingNow',
            'recentActivity',
        ]);
    });

    it('asks for everything when nothing is hidden', async () => {
        preferences.mockResolvedValue({ hiddenBlocks: [] });

        await expect(readHome(null)).resolves.toEqual({ hiddenBlocks: [], summary: SUMMARY });
        expect(getHomeSummaryAction).toHaveBeenCalledWith(null, null, undefined);
    });

    it('shows everything when the choice cannot be read', async () => {
        preferences.mockRejectedValue(new Error('503'));

        await expect(readHome(null)).resolves.toEqual({ hiddenBlocks: null, summary: SUMMARY });
        expect(getHomeSummaryAction).toHaveBeenCalledWith(null, null, undefined);
    });

    it('leaves out a stored name this version does not know', async () => {
        preferences.mockResolvedValue({ hiddenBlocks: ['a-block-of-tomorrow'] });

        await expect(readHome(null)).resolves.toMatchObject({ hiddenBlocks: [] });
        expect(getHomeSummaryAction).toHaveBeenCalledWith(null, null, undefined);
    });

    it('keeps the choice when the morning read itself fails', async () => {
        preferences.mockResolvedValue({ hiddenBlocks: ['today'] });
        getHomeSummaryAction.mockRejectedValue(new Error('503'));

        await expect(readHome(null)).resolves.toEqual({ hiddenBlocks: ['today'], summary: null });
    });
});
