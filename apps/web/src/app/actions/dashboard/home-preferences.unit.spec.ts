import { beforeEach, describe, expect, it, vi } from 'vitest';

const { preferences, updatePreferences, revalidatePath, getAuth } = vi.hoisted(() => ({
    preferences: vi.fn(),
    updatePreferences: vi.fn(),
    revalidatePath: vi.fn(),
    getAuth: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({
    redirect: (path: string) => {
        throw new Error(`NEXT_REDIRECT:${path}`);
    },
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: getAuth }));
vi.mock('@/lib/api/home', () => ({ homeAPI: { preferences, updatePreferences } }));

import { updateHomePreferencesAction } from './home-preferences';

describe('updateHomePreferencesAction', () => {
    beforeEach(() => {
        preferences.mockReset().mockResolvedValue({ hiddenBlocks: [] });
        updatePreferences.mockReset().mockResolvedValue({ hiddenBlocks: ['today'] });
        revalidatePath.mockReset();
        getAuth.mockReset().mockResolvedValue({ id: 'user-1', username: 'nina' });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('saves the hidden blocks and renders Home again', async () => {
        await expect(updateHomePreferencesAction({ hide: ['today'] })).resolves.toBe(true);

        expect(updatePreferences).toHaveBeenCalledWith(['today']);
        expect(revalidatePath).toHaveBeenCalledWith('/[locale]/(dashboard)/(home)', 'page');
    });

    it('keeps what was hidden on another device since this page was opened', async () => {
        preferences.mockResolvedValue({ hiddenBlocks: ['thisWeek', 'workingNow'] });

        await updateHomePreferencesAction({ hide: ['today'] });
        expect(updatePreferences).toHaveBeenLastCalledWith(['workingNow', 'today', 'thisWeek']);

        await updateHomePreferencesAction({ show: ['workingNow', 'today'] });
        expect(updatePreferences).toHaveBeenLastCalledWith(['thisWeek']);
    });

    it('answers that they were not saved', async () => {
        updatePreferences.mockRejectedValue(new Error('503'));

        await expect(updateHomePreferencesAction({ show: ['today'] })).resolves.toBe(false);
        expect(revalidatePath).not.toHaveBeenCalled();
    });

    it('saves nothing when the stored choice cannot be read', async () => {
        preferences.mockRejectedValue(new Error('503'));

        await expect(updateHomePreferencesAction({ hide: ['today'] })).resolves.toBe(false);
        expect(updatePreferences).not.toHaveBeenCalled();
    });

    it('sends a signed-out person to the sign-in page without a request', async () => {
        getAuth.mockResolvedValue(null);

        await expect(updateHomePreferencesAction({ hide: ['today'] })).rejects.toThrow(
            'NEXT_REDIRECT',
        );
        expect(updatePreferences).not.toHaveBeenCalled();
    });
});
