import { beforeEach, describe, expect, it, vi } from 'vitest';

const { checkSlug, createProject, getAuthFromCookie } = vi.hoisted(() => ({
    checkSlug: vi.fn(),
    createProject: vi.fn(),
    getAuthFromCookie: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
    redirect: (address: string) => {
        throw new Error(`redirect ${address}`);
    },
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie }));
vi.mock('@/lib/api', () => ({ workAPI: { checkSlug, createProject } }));
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
            readonly code?: string,
        ) {
            super(message);
        }
    },
}));

import { ApiResponseError } from '@/lib/api/server-api';
import { NoAnswerError } from '@/lib/no-answer-error';
import { createProjectWork } from './project-works';

describe('createProjectWork', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        getAuthFromCookie.mockReset().mockResolvedValue({ id: 'u1' });
        checkSlug
            .mockReset()
            .mockImplementation(async (slug: string) => ({ available: true, slug }));
        createProject
            .mockReset()
            .mockImplementation(async (data: { name: string }) => ({ id: 'w7', name: data.name }));
    });

    it('sends the trimmed name and description, and answers the new Project', async () => {
        const result = await createProjectWork({
            name: ' Office move ',
            description: ' Before March ',
        });

        expect(createProject).toHaveBeenCalledWith({
            name: 'Office move',
            description: 'Before March',
            slug: 'office-move',
        });
        expect(result).toEqual({ success: true, project: { id: 'w7', name: 'Office move' } });
    });

    it('takes the next free slug when a Work of that name is there already', async () => {
        checkSlug.mockResolvedValue({
            available: false,
            slug: 'office-move',
            suggestion: 'office-move-2',
        });

        await createProjectWork({ name: 'Office move' });

        expect(createProject).toHaveBeenCalledWith({ name: 'Office move', slug: 'office-move-2' });
    });

    it('finds a slug for a name without a Latin letter', async () => {
        await createProjectWork({ name: 'オフィス移転' });

        const { slug } = createProject.mock.calls[0][0];
        expect(slug).toMatch(/^project-[a-z0-9]+$/);
    });

    it.each([
        ['a blank name', { name: '  ' }],
        ['a name of 101 characters', { name: 'n'.repeat(101) }],
        ['a description of 2001 characters', { name: 'Move', description: 'd'.repeat(2001) }],
    ])('sends nothing for %s', async (_what, input) => {
        expect(await createProjectWork(input)).toEqual({ success: false, isDisabled: false });
        expect(createProject).not.toHaveBeenCalled();
    });

    it('tells "Projects are off" from another refusal', async () => {
        createProject.mockRejectedValueOnce(
            new ApiResponseError('Projects are off', 400, 'project_works_disabled'),
        );
        expect(await createProjectWork({ name: 'Move' })).toMatchObject({ isDisabled: true });

        createProject.mockRejectedValueOnce(new ApiResponseError('Too many Works', 403));
        expect(await createProjectWork({ name: 'Move' })).toEqual({
            success: false,
            isDisabled: false,
            error: 'Too many Works',
        });
    });

    it('keeps the text of a server fault in the console', async () => {
        const fault = new ApiResponseError('SqliteError: no such column: work.website', 500);
        createProject.mockRejectedValueOnce(fault);

        const result = await createProjectWork({ name: 'Move' });

        expect(result).toEqual({ success: false, isDisabled: false });
        expect(console.error).toHaveBeenCalledWith('Failed to create project:', fault);
    });

    it.each([
        ['no answer', new NoAnswerError('Look first', new TypeError('fetch failed'))],
        ['a failure of the server', new ApiResponseError('Look first', 502)],
    ])('does not call it a refusal after %s', async (_what, error) => {
        createProject.mockRejectedValueOnce(error);

        expect(await createProjectWork({ name: 'Move' })).toEqual({
            success: false,
            error: 'Look first',
            isLostAnswer: true,
        });
    });

    it('sends somebody who is signed out to the sign-in page', async () => {
        getAuthFromCookie.mockResolvedValue(null);

        await expect(createProjectWork({ name: 'Move' })).rejects.toThrow('redirect /login');
        expect(createProject).not.toHaveBeenCalled();
    });
});
