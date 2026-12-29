import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Task } from '@/lib/api/tasks';

const { read } = vi.hoisted(() => ({ read: vi.fn() }));

vi.mock('@/app/actions/tasks', () => ({ listTasksWithRunsAction: read }));

import { useTaskRunPolling } from './use-task-run-polling';

const running = (fields: Partial<Task> = {}) =>
    ({ id: 'one', run: { status: 'running' }, ...fields }) as Task;

async function pollOnce(tasks: Task[]) {
    renderHook(() => useTaskRunPolling(tasks, vi.fn()));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
}

beforeEach(() => {
    vi.useFakeTimers();
    read.mockReset().mockResolvedValue([]);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('useTaskRunPolling', () => {
    it('also reads the hidden Tasks while the board shows one', async () => {
        await pollOnce([running({ hiddenFromBoard: true })]);
        expect(read).toHaveBeenCalledWith({ includeHidden: true });
    });

    it('asks as before when no hidden Task is on the board', async () => {
        await pollOnce([running()]);
        expect(read).toHaveBeenCalledWith({});
    });
});
