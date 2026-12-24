import type { Agent } from '../../entities/agent.entity';
import { AgentRunService, type AgentRunContext } from '../agent-run.service';
import { readTaskWorkIds, type RunTaskReader } from '../run-task-works';

type TaskRow = { workId: string | null; parentTaskId: string | null };

function readerOf(rows: Record<string, TaskRow>): RunTaskReader & { findById: jest.Mock } {
    return { findById: jest.fn(async (id: string) => rows[id] ?? null) };
}

describe('readTaskWorkIds', () => {
    it('gives the Work of a Task', async () => {
        const reader = readerOf({ 'task-1': { workId: 'work-1', parentTaskId: null } });

        await expect(readTaskWorkIds(reader, 'task-1')).resolves.toEqual(['work-1']);
    });

    it('goes up to the Task that a delegated run helps with', async () => {
        const reader = readerOf({
            child: { workId: 'work-1', parentTaskId: 'middle' },
            middle: { workId: 'work-1', parentTaskId: 'top' },
            top: { workId: null, parentTaskId: null },
        });

        await expect(readTaskWorkIds(reader, 'child')).resolves.toEqual(['work-1', null]);
    });

    it('fails when a Task cannot be found', async () => {
        const reader = readerOf({ child: { workId: 'work-1', parentTaskId: 'gone' } });

        await expect(readTaskWorkIds(reader, 'child')).rejects.toThrow('gone could not be found');
    });

    it('stops at Tasks that point at each other', async () => {
        const reader = readerOf({
            one: { workId: 'work-1', parentTaskId: 'two' },
            two: { workId: 'work-1', parentTaskId: 'one' },
        });

        await expect(readTaskWorkIds(reader, 'one')).rejects.toThrow('too many Tasks above it');
    });
});

describe('AgentRunService hands the Works of its Task to the tools', () => {
    const agent = { id: 'agent-1', userId: 'person-1', workId: 'work-1' } as unknown as Agent;

    async function contextOf(
        run: Partial<AgentRunContext>,
        reader: RunTaskReader | undefined,
    ): Promise<Record<string, unknown>> {
        const resolveGrantedTools = jest.fn().mockResolvedValue({ tools: [], refused: [] });
        const service = Object.create(AgentRunService.prototype) as AgentRunService;
        const context = { runId: 'run-1', ...run } as AgentRunContext;
        const internals = Object.assign(service, {
            logger: { warn: jest.fn() },
            toolService: { resolveGrantedTools },
            runTasks: reader,
        }) as unknown as {
            readWorksOfTask(context: AgentRunContext): Promise<Array<string | null> | undefined>;
            resolveToolsForRun(...args: unknown[]): Promise<unknown>;
        };
        const taskWorkIds = await internals.readWorksOfTask(context);
        await internals.resolveToolsForRun(
            agent,
            'run-1',
            new Set(),
            null,
            null,
            context.taskId,
            false,
            false,
            taskWorkIds,
        );
        return resolveGrantedTools.mock.calls[0][1];
    }

    it('with a Task', async () => {
        const reader = readerOf({ 'task-1': { workId: 'work-2', parentTaskId: null } });

        const context = await contextOf({ taskId: 'task-1' }, reader);

        expect(context).toMatchObject({ taskId: 'task-1', taskWorkIds: ['work-2'] });
    });

    it('without a Task, and without a read', async () => {
        const reader = readerOf({});

        expect(await contextOf({}, reader)).not.toHaveProperty('taskWorkIds');
        expect(reader.findById).not.toHaveBeenCalled();
    });

    it.each([
        ['the Task cannot be read', readerOf({})],
        ['nothing can read Tasks', undefined],
    ])('leaves them out when %s', async (_reason, reader) => {
        const context = await contextOf({ taskId: 'task-1' }, reader);

        expect(context).toMatchObject({ taskId: 'task-1' });
        expect(context).not.toHaveProperty('taskWorkIds');
    });
});
