import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hiddenServerError } from '@/lib/__tests__/hidden-server-error';

const toastError = vi.fn();
const enablePlugin = vi.fn();
const disablePlugin = vi.fn();

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('sonner', () => ({
    toast: { error: (message: string) => toastError(message) },
}));
vi.mock('@/app/actions/plugins', () => ({
    enablePlugin: (...args: unknown[]) => enablePlugin(...args),
    disablePlugin: (...args: unknown[]) => disablePlugin(...args),
}));

import { usePluginToggle } from './use-plugin-toggle';

function renderToggle(enabled: boolean) {
    return renderHook(() =>
        usePluginToggle({ pluginId: 'tavily', enabled, visibility: 'user-only' }),
    );
}

describe('usePluginToggle errors', () => {
    beforeEach(() => {
        toastError.mockReset();
        enablePlugin.mockReset();
        disablePlugin.mockReset();
    });

    it("shows the page's text when a production build hides why the enable failed", async () => {
        enablePlugin.mockRejectedValue(hiddenServerError());
        const { result } = renderToggle(false);

        act(() => result.current.handleToggle());

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('enableFailed'));
        expect(result.current.optimisticEnabled).toBe(false);
    });

    it('shows the reason the action returned for a failed enable', async () => {
        enablePlugin.mockResolvedValue({ success: false, error: 'Add an API key first.' });
        const { result } = renderToggle(false);

        act(() => result.current.handleToggle());

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('Add an API key first.'));
    });

    it("shows the page's text when a production build hides why the disable failed", async () => {
        disablePlugin.mockRejectedValue(hiddenServerError());
        const { result } = renderToggle(true);

        act(() => result.current.handleToggle());
        act(() => result.current.handleToggle());

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('disableFailed'));
        expect(result.current.optimisticEnabled).toBe(true);
    });
});
