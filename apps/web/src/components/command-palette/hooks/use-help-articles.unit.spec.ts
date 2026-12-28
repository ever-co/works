import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useHelpArticles } from './use-help-articles';

const mocks = vi.hoisted(() => ({ loaded: vi.fn() }));

vi.mock('@/lib/help/help-target', () => {
    mocks.loaded();
    return { getHelpArticles: () => [{ id: 'goals' }] };
});

describe('useHelpArticles', () => {
    it('loads the manual only once the palette is open, and keeps it', async () => {
        const view = renderHook(({ isOpen }) => useHelpArticles(isOpen), {
            initialProps: { isOpen: false },
        });
        await Promise.resolve();
        expect(mocks.loaded).not.toHaveBeenCalled();
        expect(view.result.current).toEqual([]);

        view.rerender({ isOpen: true });
        await waitFor(() => expect(view.result.current).toHaveLength(1));

        view.rerender({ isOpen: false });
        view.rerender({ isOpen: true });
        expect(view.result.current).toHaveLength(1);
        expect(mocks.loaded).toHaveBeenCalledTimes(1);
    });
});
