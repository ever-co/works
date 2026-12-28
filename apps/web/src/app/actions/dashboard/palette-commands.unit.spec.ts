import { beforeEach, describe, expect, it, vi } from 'vitest';

const { agentsList, missionsList, tasksList, worksList } = vi.hoisted(() => ({
    agentsList: vi.fn(),
    missionsList: vi.fn(),
    tasksList: vi.fn(),
    worksList: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getAuthFromCookie: vi.fn(async () => ({ id: 'user-1' })) }));
vi.mock('@/lib/api', () => ({ workAPI: { getAll: worksList } }));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: { list: agentsList } }));
vi.mock('@/lib/api/missions', () => ({ missionsAPI: { list: missionsList } }));
vi.mock('@/lib/api/tasks', () => ({ tasksAPI: { list: tasksList } }));
vi.mock('@/app/actions/agents', () => ({
    pauseAgentAction: vi.fn(),
    resumeAgentAction: vi.fn(),
}));
vi.mock('@/app/actions/dashboard/missions', () => ({
    pauseMissionAction: vi.fn(),
    resumeMissionAction: vi.fn(),
}));

import type { PaletteTargetKind } from '@/lib/palette/command-targets';
import { listPaletteTargetsAction } from './palette-commands';

interface ListQuery {
    view?: string;
    search?: string;
}

function tasks(count: number) {
    return Array.from({ length: count }, (_, index) => ({
        id: `task-${index}`,
        title: `Task ${index}`,
        slug: `T-${index}`,
        status: 'todo',
    }));
}

function counted<T>(data: T[], total = data.length) {
    return { data, meta: { total, limit: 100, offset: 0 } };
}

async function pageOf(kind: PaletteTargetKind, query = '') {
    const answer = await listPaletteTargetsAction(kind, query);
    if (!answer.ok) throw new Error(`The list was refused: ${answer.message}`);
    return answer.page;
}

describe('the records a command of the search box can act on', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        agentsList.mockResolvedValue(counted([]));
        missionsList.mockResolvedValue([]);
        tasksList.mockResolvedValue(counted([]));
        worksList.mockResolvedValue({ works: [], total: 0 });
    });

    it('says that more Tasks exist when the API left some out of a full page', async () => {
        tasksList.mockResolvedValue(counted(tasks(97), 147));

        const page = await pageOf('task');

        expect(page.targets).toHaveLength(97);
        expect(page.isComplete).toBe(false);
    });

    it('calls a full page complete when it holds every Task', async () => {
        tasksList.mockResolvedValue(counted(tasks(100)));

        const page = await pageOf('task');

        expect(page.targets).toHaveLength(100);
        expect(page.isComplete).toBe(true);
    });

    it('keeps the own records and says some are missing when those of colleagues fail', async () => {
        const [mine] = tasks(1);
        tasksList.mockImplementation(async ({ view }: ListQuery) => {
            if (view !== 'mine') throw new Error('The API did not answer');
            return counted([mine]);
        });

        const page = await pageOf('task');

        expect(page.targets.map(({ id }) => id)).toEqual([mine.id]);
        expect(page.isComplete).toBe(false);
    });

    it('shortens a long search for Agents to what the API accepts', async () => {
        await pageOf('agent', 'a'.repeat(120));

        const searches = agentsList.mock.calls.map(([query]: [ListQuery]) => query.search);
        expect(searches).toEqual(['a'.repeat(80), 'a'.repeat(80)]);
    });

    it('lets the person change only their own records', async () => {
        const [mine, theirs] = tasks(2);
        tasksList.mockImplementation(async ({ view }: ListQuery) =>
            counted(view === 'mine' ? [mine] : [mine, theirs]),
        );

        const page = await pageOf('task');

        expect(page.targets.map(({ id, canChange }) => [id, canChange])).toEqual([
            [mine.id, true],
            [theirs.id, false],
        ]);
    });
});
