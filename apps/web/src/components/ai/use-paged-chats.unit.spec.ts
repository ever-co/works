import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePagedChats } from './use-paged-chats';

interface Chat {
    id: string;
}

const readPage = vi.fn();

/** The chats `from` to `to` of a list with `total` of them. */
function chats(from: number, to: number, total: number) {
    const conversations: Chat[] = Array.from({ length: to - from + 1 }, (_, index) => ({
        id: `c${from + index}`,
    }));
    return { conversations, total };
}

async function openList() {
    const view = renderHook(() => usePagedChats<Chat>(readPage));
    await act(() => view.result.current.showLatest());
    return view;
}

describe('usePagedChats', () => {
    beforeEach(() => readPage.mockReset());

    it('reaches chat 70 of 70, each chat once, and then offers nothing older', async () => {
        readPage.mockResolvedValueOnce(chats(1, 50, 70));
        const { result } = await openList();
        expect(result.current.hasOlder).toBe(true);

        // Chat 50 comes again: a new chat was started in the meantime.
        readPage.mockResolvedValueOnce(chats(50, 70, 71));
        await act(() => result.current.showOlder());

        expect(readPage).toHaveBeenLastCalledWith(50);
        expect(result.current.rows).toHaveLength(70);
        expect(result.current.rows?.at(-1)?.id).toBe('c70');
        expect(result.current.hasOlder).toBe(false);
    });

    it('keeps the loaded chats when the older ones cannot be read, and tries again', async () => {
        readPage.mockResolvedValueOnce(chats(1, 50, 70));
        const { result } = await openList();

        readPage.mockRejectedValueOnce(new Error('offline'));
        await act(() => result.current.showOlder());
        expect(result.current.olderRead).toBe('failed');
        expect(result.current.rows).toHaveLength(50);
        expect(result.current.hasOlder).toBe(true);

        readPage.mockResolvedValueOnce(chats(51, 70, 70));
        await act(() => result.current.showOlder());
        expect(result.current.olderRead).toBe('idle');
        expect(result.current.rows).toHaveLength(70);
    });

    it('skips no chat after one was deleted', async () => {
        readPage.mockResolvedValueOnce(chats(1, 50, 70));
        const { result } = await openList();
        act(() => result.current.removeRow('c3'));

        readPage.mockResolvedValueOnce(chats(51, 70, 69));
        await act(() => result.current.showOlder());

        expect(readPage).toHaveBeenLastCalledWith(49);
        expect(result.current.rows).toHaveLength(69);
    });

    it('drops an older page that arrives after the list was read again', async () => {
        readPage.mockResolvedValueOnce(chats(1, 50, 70));
        const { result } = await openList();
        let answer: (page: ReturnType<typeof chats>) => void = () => {};
        readPage.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        let older: Promise<void> = Promise.resolve();
        act(() => {
            older = result.current.showOlder();
        });

        readPage.mockResolvedValueOnce(chats(1, 50, 70));
        await act(() => result.current.showLatest());
        await act(async () => {
            answer(chats(51, 70, 70));
            await older;
        });

        expect(result.current.rows).toHaveLength(50);
        expect(result.current.hasOlder).toBe(true);
    });

    it('says when the list itself could not be read', async () => {
        readPage.mockRejectedValueOnce(new Error('offline'));
        const { result } = await openList();
        expect(result.current.latestRead).toBe('failed');
        expect(result.current.rows).toBeNull();
    });
});
