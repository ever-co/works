import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { TaskChatMessage } from '@/lib/api/tasks';
import {
    TASK_CHAT_AFTER_SENT_MS,
    TASK_CHAT_IDLE_MS,
    TASK_CHAT_POLL_MS,
    useTaskChat,
} from './use-task-chat';

const readTaskChatAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/actions/tasks', () => ({ readTaskChatAction }));

const messageOf = (n: number, change: Partial<TaskChatMessage> = {}) =>
    ({ id: `m${n}`, body: `Message ${n}`, editedAt: null, ...change }) as TaskChatMessage;
/** The messages from `first` to `last`, as the chat holds them. */
const range = (first: number, last: number) =>
    Array.from({ length: last - first + 1 }, (_, index) => messageOf(first + index));
const idsOf = (messages: TaskChatMessage[]) => messages.map((message) => message.id);

function setVisibility(value: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Sofia opens a Task whose chat has 63 messages. */
const openChat = () => renderHook(() => useTaskChat('t1', range(14, 63), 63));

describe('useTaskChat', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setVisibility('visible');
        readTaskChatAction.mockReset().mockResolvedValue({ messages: range(14, 63), total: 63 });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('shows an answer of the Agent once, ten seconds later', async () => {
        const { result } = openChat();
        readTaskChatAction.mockResolvedValue({ messages: range(15, 64), total: 64 });

        await wait(TASK_CHAT_POLL_MS);
        await wait(TASK_CHAT_POLL_MS);

        expect(idsOf(result.current.messages)).toEqual(idsOf(range(14, 64)));
        expect(result.current.arrived?.id).toBe('m64');
        expect(result.current.earlierCount).toBe(13);
    });

    it('asks nothing in a hidden tab, nor in one nobody has touched for half an hour', async () => {
        openChat();
        setVisibility('hidden');
        await wait(TASK_CHAT_POLL_MS * 3);
        expect(readTaskChatAction).not.toHaveBeenCalled();

        setVisibility('visible');
        await wait(TASK_CHAT_IDLE_MS);
        const asked = readTaskChatAction.mock.calls.length;
        await wait(TASK_CHAT_POLL_MS * 6);
        expect(readTaskChatAction).toHaveBeenCalledTimes(asked);

        document.dispatchEvent(new Event('keydown'));
        await wait(TASK_CHAT_POLL_MS);
        expect(readTaskChatAction).toHaveBeenCalledTimes(asked + 1);
    });

    it('puts the earlier messages in front', async () => {
        const { result } = openChat();
        readTaskChatAction.mockResolvedValue({ messages: range(1, 13), total: null });

        await act(() => result.current.loadEarlier());

        expect(readTaskChatAction).toHaveBeenCalledWith('t1', { offset: 0, limit: 13 });
        expect(idsOf(result.current.messages)).toEqual(idsOf(range(1, 63)));
        expect(result.current.earlierCount).toBe(0);
    });

    it('keeps what is shown when the earlier messages can not be read', async () => {
        const { result } = openChat();
        readTaskChatAction.mockResolvedValue(null);

        await act(() => result.current.loadEarlier());

        expect(result.current.hasEarlierFailed).toBe(true);
        expect(result.current.messages).toHaveLength(50);
    });

    it('takes over a change and a deletion', async () => {
        const { result } = openChat();
        const changed = messageOf(30, { body: 'Corrected', editedAt: '2026-12-29T10:00:00.000Z' });
        const left = [messageOf(13), ...range(14, 63)].filter((message) => message.id !== 'm40');
        const read = left.map((message) => (message.id === 'm30' ? changed : message));
        readTaskChatAction.mockResolvedValue({ messages: read, total: 62 });

        await wait(TASK_CHAT_POLL_MS);

        expect(idsOf(result.current.messages)).toEqual(idsOf(read));
        expect(result.current.messages.find((message) => message.id === 'm30')).toBe(changed);
        expect(result.current.earlierCount).toBe(12);
        expect(result.current.arrived).toBeNull();
    });

    it('asks soon after an own message, and shows that message once', async () => {
        const { result } = openChat();
        act(() => result.current.addSent(messageOf(64)));
        readTaskChatAction.mockResolvedValue({ messages: range(16, 65), total: 65 });

        await wait(TASK_CHAT_AFTER_SENT_MS);

        expect(readTaskChatAction).toHaveBeenCalledTimes(1);
        expect(idsOf(result.current.messages)).toEqual(idsOf(range(14, 65)));
    });

    it('drops an answer that does not know the message sent meanwhile', async () => {
        const { result } = openChat();
        let answer: (page: unknown) => void = () => undefined;
        readTaskChatAction.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        await wait(TASK_CHAT_POLL_MS);
        act(() => result.current.addSent(messageOf(64)));

        await act(async () => answer({ messages: range(14, 63), total: 63 }));

        expect(result.current.messages.at(-1)?.id).toBe('m64');
    });

    it('asks nothing of an API that does not tell how many messages there are', async () => {
        const { result } = renderHook(() => useTaskChat('t1', range(1, 50), null));
        await wait(TASK_CHAT_POLL_MS * 2);
        expect(readTaskChatAction).not.toHaveBeenCalled();
        expect(result.current.earlierCount).toBe(0);
    });
});
