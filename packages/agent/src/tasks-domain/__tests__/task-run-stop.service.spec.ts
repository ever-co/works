import { DataSource } from 'typeorm';
import { ENTITIES } from '@src/database/_entities-inventory';
import { AgentRepository } from '@src/database/repositories/agent.repository';
import { AgentRunRepository } from '@src/database/repositories/agent-run.repository';
import { AgentRun } from '@src/entities/agent-run.entity';
import { TaskRunCancelledListener } from '../task-run-cancelled.listener';
import { RUN_OF_CANCELLED_TASK_NOTE, TaskRunStopService } from '../task-run-stop.service';

/**
 * Salma cancels a Task. One run works on it, one waits for a free place, and
 * somebody is waiting for an answer in its chat.
 */
describe('TaskRunStopService', () => {
    const SALMA = '11111111-1111-4111-8111-111111111111';
    const COLLEAGUE = '22222222-2222-4222-8222-222222222222';
    const NORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const TASK = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const WORKING = '00000000-0000-4000-8000-000000000001';
    const WAITING = '00000000-0000-4000-8000-000000000002';
    const CHAT = '00000000-0000-4000-8000-000000000003';
    const OF_COLLEAGUE = '00000000-0000-4000-8000-000000000004';

    let dataSource: DataSource;
    let runs: AgentRunRepository;
    let cancelAtTheWorker: jest.Mock;
    let service: TaskRunStopService;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        runs = new AgentRunRepository(dataSource.getRepository(AgentRun));
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(AgentRun).clear();
        cancelAtTheWorker = jest.fn().mockResolvedValue('cancelled');
        const agents = {
            findNamesByIds: async () => [{ id: NORA, name: 'Nora', userId: SALMA }],
        };
        service = new TaskRunStopService(runs, agents as unknown as AgentRepository, {
            cancel: cancelAtTheWorker,
        });
        const open = { userId: SALMA, agentId: NORA, taskId: TASK, triggerKind: 'task' as const };
        const running = { status: 'running' as const, startedAt: new Date() };
        const parked = { status: 'queued' as const, queuedReason: 'concurrency-limit' };
        const repo = dataSource.getRepository(AgentRun);
        await repo.save(
            [
                { ...open, ...running, id: WORKING, triggerRunId: 'job-1' },
                { ...open, ...parked, id: WAITING },
                { ...open, ...parked, id: CHAT, triggerKind: 'chat' as const },
                { ...open, ...running, id: OF_COLLEAGUE, userId: COLLEAGUE },
            ].map((run) => repo.create(run)),
        );
    });

    async function statusOf(id: string): Promise<string> {
        const run = await dataSource.getRepository(AgentRun).findOneByOrFail({ id });
        return run.status;
    }

    it('takes the waiting run out of the queue and names the one that works on', async () => {
        const answer = await service.stopRunsOf(TASK, SALMA, 'waiting');

        expect(answer).toEqual({
            stoppedRuns: 1,
            liveRuns: [{ id: WORKING, agentId: NORA, agentName: 'Nora' }],
        });
        const waiting = await dataSource.getRepository(AgentRun).findOneByOrFail({ id: WAITING });
        expect(waiting.status).toBe('cancelled');
        expect(waiting.errorMessage).toBe(RUN_OF_CANCELLED_TASK_NOTE);
        expect(await statusOf(WORKING)).toBe('running');
        expect(cancelAtTheWorker).not.toHaveBeenCalled();
    });

    it('stops the working run too when asked, here and at its worker', async () => {
        const answer = await service.stopRunsOf(TASK, SALMA, 'all');

        expect(answer).toEqual({ stoppedRuns: 2, liveRuns: [] });
        expect(await statusOf(WORKING)).toBe('cancelled');
        expect(cancelAtTheWorker).toHaveBeenCalledTimes(1);
        expect(cancelAtTheWorker).toHaveBeenCalledWith('job-1');
    });

    it('leaves an answer in the chat and the run of another person alone', async () => {
        await service.stopRunsOf(TASK, SALMA, 'all');

        expect(await statusOf(CHAT)).toBe('queued');
        expect(await statusOf(OF_COLLEAGUE)).toBe('running');
    });

    it('puts the end of a cancelled run on its Task, but not of a chat answer', async () => {
        const recordTerminal = jest.fn().mockResolvedValue(true);
        const listener = new TaskRunCancelledListener(runs, { recordTerminal } as never);
        const ended = (runId: string) =>
            listener.handleRunTerminal({ runId, status: 'cancelled' } as never);

        await ended(WORKING);
        await ended(CHAT);

        expect(recordTerminal).toHaveBeenCalledTimes(1);
        expect(recordTerminal).toHaveBeenCalledWith(TASK, WORKING, 'cancelled');
    });
});
