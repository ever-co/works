import { beforeEach, describe, expect, it, vi } from 'vitest';

const { update } = vi.hoisted(() => ({ update: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn() }));
vi.mock('@/lib/api/skills', () => ({ skillsAPI: { update } }));

import { ApiResponseError } from '@/lib/api/server-api';
import { saveSkillCommandAction } from './skills';

beforeEach(() => {
    update.mockReset();
});

describe('saving the chat command of a Skill', () => {
    it('sends only the command and gives back what was saved', async () => {
        update.mockResolvedValue({ id: 'skill-1', invocationSlug: 'offers' });

        const result = await saveSkillCommandAction('skill-1', 'offers');

        expect(result).toEqual({ success: true, invocationSlug: 'offers' });
        expect(update).toHaveBeenCalledWith('skill-1', { invocationSlug: 'offers' });
    });

    it('removes the command', async () => {
        update.mockResolvedValue({ id: 'skill-1', invocationSlug: null });

        const result = await saveSkillCommandAction('skill-1', null);

        expect(result).toEqual({ success: true, invocationSlug: null });
        expect(update).toHaveBeenCalledWith('skill-1', { invocationSlug: null });
    });

    it.each([
        [400, 'invalid'],
        [409, 'taken'],
    ])('gives back the refusal with status %i as "%s"', async (status, reason) => {
        update.mockRejectedValue(new ApiResponseError('Refused', status));

        const result = await saveSkillCommandAction('skill-1', 'my offers');

        expect(result).toEqual({ success: false, reason });
    });

    it.each([new ApiResponseError('Internal server error', 500), new Error('fetch failed')])(
        'throws every other error on: %s',
        async (error) => {
            update.mockRejectedValue(error);

            await expect(saveSkillCommandAction('skill-1', 'offers')).rejects.toBe(error);
        },
    );
});
