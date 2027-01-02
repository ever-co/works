import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { updateSettings, updateWorkSettings } = vi.hoisted(() => ({
    updateSettings: vi.fn(),
    updateWorkSettings: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api/server-api', () => {
    class ApiResponseError extends Error {
        constructor(
            message: string,
            readonly statusCode: number,
            readonly code?: string,
        ) {
            super(message);
        }
    }
    return { ApiResponseError };
});
vi.mock('@/lib/api/plugins', () => ({ pluginsAPI: { updateSettings, updateWorkSettings } }));
vi.mock('@/lib/api/plugins-capabilities/deploy', () => ({ deployAPI: {} }));
vi.mock('@/lib/api/plugins-capabilities/device-auth', () => ({ deviceAuthAPI: {} }));
vi.mock('@/lib/api/plugins-capabilities/composio', () => ({ composioAPI: {} }));
vi.mock('@/lib/api/plugins-capabilities/composio-triggers', () => ({ composioTriggersAPI: {} }));

import { ApiResponseError } from '@/lib/api/server-api';
import { updatePluginSettings, updateWorkPluginSettings } from './plugins';

describe('saving plugin settings', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => vi.restoreAllMocks());

    it('passes the reason of the API on', async () => {
        const refused = new ApiResponseError('not loaded', 503, 'PLUGIN_LOAD_FAILED');
        updateSettings.mockRejectedValue(refused);
        updateWorkSettings.mockRejectedValue(refused);

        const forPerson = await updatePluginSettings('k8s', {});
        const forWork = await updateWorkPluginSettings('work-1', 'k8s', {});

        expect(forPerson).toMatchObject({ success: false, code: 'PLUGIN_LOAD_FAILED' });
        expect(forWork).toMatchObject({ success: false, code: 'PLUGIN_LOAD_FAILED' });
    });

    it('names no reason when the API was not reached', async () => {
        updateSettings.mockRejectedValue(new TypeError('fetch failed'));

        const result = await updatePluginSettings('k8s', {});

        expect(result.success).toBe(false);
        expect(result.code).toBeUndefined();
    });
});
