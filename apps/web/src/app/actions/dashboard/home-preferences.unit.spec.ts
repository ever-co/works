import { beforeEach, describe, expect, it, vi } from 'vitest';

const { updatePreferences, revalidatePath, getAuth } = vi.hoisted(() => ({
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
vi.mock('@/lib/api/home', () => ({ homeAPI: { updatePreferences } }));

import { updateHomePreferencesAction } from './home-preferences';

describe('updateHomePreferencesAction', () => {
    beforeEach(() => {
        updatePreferences.mockReset().mockResolvedValue({ hiddenBlocks: ['today'] });
        revalidatePath.mockReset();
        getAuth.mockReset().mockResolvedValue({ id: 'user-1', username: 'nina' });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('saves the hidden blocks and renders Home again', async () => {
        await expect(updateHomePreferencesAction(['today'])).resolves.toBe(true);

        expect(updatePreferences).toHaveBeenCalledWith(['today']);
        expect(revalidatePath).toHaveBeenCalledWith('/[locale]/(dashboard)/(home)', 'page');
    });

    it('answers that they were not saved', async () => {
        updatePreferences.mockRejectedValue(new Error('503'));

        await expect(updateHomePreferencesAction([])).resolves.toBe(false);
        expect(revalidatePath).not.toHaveBeenCalled();
    });

    it('sends a signed-out person to the sign-in page without a request', async () => {
        getAuth.mockResolvedValue(null);

        await expect(updateHomePreferencesAction(['today'])).rejects.toThrow('NEXT_REDIRECT');
        expect(updatePreferences).not.toHaveBeenCalled();
    });
});
