import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), regenerate: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/api/shared-view', () => ({ sharedViewAPI: api }));
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
        ) {
            super(message);
        }
    },
}));

import { ApiResponseError } from '@/lib/api/server-api';
import { regenerateSharedViewLink } from './shared-view';

describe('regenerateSharedViewLink', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('brings the link another window made instead of replacing it again', async () => {
        const current = { link: { token: 'made-elsewhere' } };
        api.regenerate.mockRejectedValue(new ApiResponseError('shared_view_out_of_date', 409));
        api.get.mockResolvedValue(current);

        const result = await regenerateSharedViewLink('org-1', 2);

        expect(api.regenerate).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ success: false, error: 'outOfDate', current });
    });
});
