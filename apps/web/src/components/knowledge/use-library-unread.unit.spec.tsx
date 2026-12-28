import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { libraryTree } from './__tests__/library-fixtures';

const { scopeMock, treeMock } = vi.hoisted(() => ({ scopeMock: vi.fn(), treeMock: vi.fn() }));
vi.mock('@/lib/hooks/use-workspace-scope', () => ({ useWorkspaceScope: scopeMock }));
vi.mock('./library-client', () => ({ knowledgeLibraryClient: { tree: treeMock } }));

import { useLibraryUnread } from './use-library-unread';

beforeEach(() => {
    treeMock.mockReset().mockResolvedValue(libraryTree({ hasUnread: true }));
    scopeMock.mockReset().mockReturnValue({ kind: 'organization', slug: 'ever' });
});

afterEach(cleanup);

describe('useLibraryUnread', () => {
    it('raises the dot of the Library entry when the overview is open', async () => {
        const { result } = renderHook(() => useLibraryUnread(false, false));

        await waitFor(() => expect(result.current[0]).toBe(true));
    });

    it('leaves the question to the library while it is open', () => {
        renderHook(() => useLibraryUnread(true, true));

        expect(treeMock).not.toHaveBeenCalled();
    });

    it('asks nothing in the personal workspace, which has no library', () => {
        scopeMock.mockReturnValue({ kind: 'personal' });
        const { result } = renderHook(() => useLibraryUnread(true, false));

        expect(treeMock).not.toHaveBeenCalled();
        expect(result.current[0]).toBe(false);
    });

    it('shows no dot when the read fails', async () => {
        treeMock.mockRejectedValue(new Error('offline'));
        const { result } = renderHook(() => useLibraryUnread(false, false));

        await waitFor(() => expect(treeMock).toHaveBeenCalledTimes(1));
        expect(result.current[0]).toBe(false);
    });
});
