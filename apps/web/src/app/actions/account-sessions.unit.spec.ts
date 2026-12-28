import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    end: vi.fn(),
    endOthers: vi.fn(),
    revalidatePath: vi.fn(),
    ApiResponseError: class extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
        ) {
            super(message);
        }
    },
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/api/account-sessions', () => ({
    accountSessionsAPI: { end: mocks.end, endOthers: mocks.endOthers },
}));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError: mocks.ApiResponseError }));

import { signOutOnePlace, signOutOtherPlaces } from './account-sessions';

describe('signing out other places', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('counts a session that ended in the meantime as signed out', async () => {
        mocks.end.mockRejectedValue(new mocks.ApiResponseError('not open', 404));

        await expect(signOutOnePlace('phone')).resolves.toEqual({ success: true });
    });

    it('says that it did not work when the API fails', async () => {
        mocks.end.mockRejectedValue(new mocks.ApiResponseError('down', 503));
        mocks.endOthers.mockRejectedValue(new mocks.ApiResponseError('not known', 409));

        await expect(signOutOnePlace('phone')).resolves.toEqual({
            success: false,
            error: 'failed',
        });
        await expect(signOutOtherPlaces()).resolves.toEqual({ success: false, error: 'failed' });
        expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });

    it('asks the API nothing without a session', async () => {
        await expect(signOutOnePlace('')).resolves.toMatchObject({ success: false });

        expect(mocks.end).not.toHaveBeenCalled();
    });
});
