import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListTasksQuery, Task } from './tasks';

const { list } = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock('./tasks', () => ({ tasksAPI: { list } }));

import { readScopedTasks } from './scoped-tasks';

const DONE = 90;
const CANCELLED = 10;
const OPEN = 140;
const ALL = OPEN + CANCELLED + DONE;

function statusOf(index: number): Task['status'] {
    if (index < OPEN) return 'todo';
    if (index < OPEN + CANCELLED) return 'cancelled';
    return 'done';
}

const allTasks = Array.from(
    { length: ALL },
    (_, index) => ({ id: `t${index}`, status: statusOf(index) }) as Task,
);

async function answer(query: ListTasksQuery) {
    const statuses = query.status === undefined ? null : [query.status].flat();
    const matches = allTasks.filter((task) => !statuses || statuses.includes(task.status));
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 50;
    return {
        data: matches.slice(offset, offset + limit),
        meta: { total: matches.length, limit, offset },
    };
}

beforeEach(() => {
    list.mockReset();
    list.mockImplementation(answer);
});

describe('readScopedTasks', () => {
    it('counts every Task of the scope, not only the first 100', async () => {
        const result = await readScopedTasks({ workId: 'w1' }, { includeRun: true }, {});
        expect(result.tasks).toHaveLength(100);
        expect(result.total).toBe(ALL);
        expect(result.counts).toEqual({ done: DONE, open: OPEN });
    });

    it('counts with the same filter as the list, and without the rows', async () => {
        const filter: ListTasksQuery = { workId: 'w1', deliveryState: ['building'] };
        await readScopedTasks(filter, { includeRun: true }, {});
        const [listRead, ...countReads] = list.mock.calls.map(([query]) => query);
        expect(listRead).toEqual({ ...filter, includeRun: true, limit: 100 });
        expect(countReads).toHaveLength(2);
        for (const query of countReads) {
            expect(query).toMatchObject({ ...filter, limit: 1 });
            expect(query).not.toHaveProperty('includeRun');
        }
    });

    it('loads the next 100 for the address that "Show more" writes', async () => {
        const result = await readScopedTasks({ missionId: 'm1' }, {}, { shown: '200' });
        expect(result.tasks).toHaveLength(200);
        expect(result.tasks[199].id).toBe('t199');
    });

    it('counts the rows themselves once they are all there', async () => {
        const result = await readScopedTasks({ ideaId: 'i1' }, {}, { shown: '300' });
        expect(result.tasks).toHaveLength(ALL);
        expect(result.counts).toEqual({ done: DONE, open: OPEN });
        expect(list.mock.calls.every(([query]) => query.status === undefined)).toBe(true);
    });

    it('reads the Tasks with the status of the address beside the whole list', async () => {
        const address = { status: 'done' };
        const result = await readScopedTasks({ workId: 'w1' }, { includeRun: true }, address);
        expect(result.tasks).toHaveLength(100);
        expect(result.withStatus).toMatchObject({ status: 'done', total: DONE });
        expect(result.withStatus?.tasks).toHaveLength(DONE);
        expect(list).toHaveBeenCalledWith({
            workId: 'w1',
            includeRun: true,
            status: 'done',
            limit: 100,
        });
    });

    it('asks for no status when the address names none, or when every Task is there', async () => {
        const unknown = await readScopedTasks({ workId: 'w1' }, {}, { status: 'finished' });
        expect(unknown.withStatus).toBeNull();
        const whole = await readScopedTasks({ workId: 'w1' }, {}, { status: 'done', shown: '300' });
        expect(whole.withStatus).toBeNull();
    });

    it('keeps the list when only the counts cannot be read', async () => {
        list.mockImplementation(async (query: ListTasksQuery) => {
            if (query.status !== undefined) throw new Error('down');
            return answer(query);
        });
        const result = await readScopedTasks({ workId: 'w1' }, {}, { status: 'done' });
        expect(result.tasks).toHaveLength(100);
        expect(result.counts).toBeNull();
        expect(result.withStatus).toEqual({ status: 'done', tasks: null, total: 0 });
    });

    it('never answers with an empty list when the Tasks cannot be read', async () => {
        list.mockRejectedValue(new Error('down'));
        await expect(readScopedTasks({ workId: 'w1' }, {}, {})).rejects.toThrow('down');
    });
});
