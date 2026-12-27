import { beforeEach, describe, expect, it, vi } from 'vitest';

const { create, update } = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn() }));
vi.mock('@/lib/api/skills', () => ({ skillsAPI: { create, update } }));

import { ApiResponseError } from '@/lib/api/server-api';
import { createCustomSkillAction, saveSkillCommandAction } from './skills';

beforeEach(() => {
    create.mockReset();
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

describe('creating a Skill from the form', () => {
    const FORM = {
        ownerType: 'work' as const,
        ownerId: 'work-1',
        title: 'Write offers',
        description: 'Writes an offer',
        instructionsMd: '# Write offers',
        invocationSlug: 'offers',
    };

    it('gives back the new Skill', async () => {
        create.mockResolvedValue({ id: 'skill-1' });

        const result = await createCustomSkillAction(FORM);

        expect(result).toEqual({ success: true, skill: { id: 'skill-1' } });
        expect(create).toHaveBeenCalledWith(FORM);
    });

    it.each([
        [409, 'skill_slug_taken', 'titleTaken'],
        [400, 'skill_command_invalid', 'commandInvalid'],
        [409, 'skill_command_taken', 'commandTaken'],
    ])('gives back the refusal %i %s as "%s"', async (status, code, reason) => {
        create.mockRejectedValue(new ApiResponseError('Refused', status, code));

        const result = await createCustomSkillAction(FORM);

        expect(result).toEqual({ success: false, reason });
    });

    it.each([
        new ApiResponseError('Conflict', 409),
        new ApiResponseError('Too long', 400, 'something_else'),
        new Error('fetch failed'),
    ])('throws every other error on: %s', async (error) => {
        create.mockRejectedValue(error);

        await expect(createCustomSkillAction(FORM)).rejects.toBe(error);
    });
});
