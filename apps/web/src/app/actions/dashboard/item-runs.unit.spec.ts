import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    startItemPictures: vi.fn(),
    startItemLinks: vi.fn(),
    getById: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn(async () => ({ id: 'u-1' })) }));
vi.mock('@/lib/api', () => ({
    itemsGeneratorAPI: {
        startItemPictures: mocks.startItemPictures,
        startItemLinks: mocks.startItemLinks,
    },
}));
vi.mock('@/lib/api/activity-log', () => ({ activityLogAPI: { getById: mocks.getById } }));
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
import { readItemPictures, startItemLinks, startItemPictures } from './item-runs';

describe('the runs over all the items of a Work', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.startItemPictures.mockReset();
        mocks.startItemLinks.mockReset();
        mocks.getById.mockReset();
    });

    it('answers the entry to follow when the pictures are being taken', async () => {
        mocks.startItemPictures.mockResolvedValue({ status: 'started', activityId: 'a-1' });
        await expect(startItemPictures('w-1')).resolves.toEqual({
            started: true,
            activityId: 'a-1',
        });
    });

    it('starts the links for the chosen items', async () => {
        mocks.startItemLinks.mockResolvedValue({ status: 'started' });
        await expect(startItemLinks('w-1', 'all')).resolves.toEqual({ started: true });
        expect(mocks.startItemLinks).toHaveBeenCalledWith('w-1', { mode: 'all' });
    });

    it.each([
        [new ApiResponseError('Already running', 409), { reason: 'busy' }],
        [
            new ApiResponseError('No plugin', 400, 'NO_SCREENSHOT_PLUGIN'),
            { reason: 'no-screenshot-plugin' },
        ],
        [
            new ApiResponseError('Not available on this server.', 503),
            { reason: 'other', message: 'Not available on this server.' },
        ],
    ])('says why a run did not start: %s', async (error, refusal) => {
        mocks.startItemPictures.mockRejectedValue(error);
        await expect(startItemPictures('w-1')).resolves.toEqual({ started: false, refusal });
    });

    it.each([
        [{ status: 'in_progress' }, { name: 'running' }],
        [
            { status: 'completed', details: { savedCount: 41, errorCount: 6 } },
            { name: 'ended', saved: 41, failed: 6, stoppedEarly: false },
        ],
        [
            { status: 'failed', details: { savedCount: 0, errorCount: 20, stoppedEarly: true } },
            { name: 'ended', saved: 0, failed: 20, stoppedEarly: true },
        ],
        [
            {
                status: 'failed',
                details: { savedCount: 0, errorCount: 20, stoppedEarly: true, mainError: 'No key' },
            },
            { name: 'ended', saved: 0, failed: 20, stoppedEarly: true, mainError: 'No key' },
        ],
        [{ status: 'failed', details: { message: 'gone' } }, { name: 'broken' }],
    ])('reads how the run goes from its entry: %j', async (activity, state) => {
        mocks.getById.mockResolvedValue({ activity });
        await expect(readItemPictures('a-1')).resolves.toEqual(state);
    });

    it('answers nothing when the entry could not be read', async () => {
        mocks.getById.mockRejectedValue(new Error('no answer'));
        await expect(readItemPictures('a-1')).resolves.toBeNull();
    });
});
