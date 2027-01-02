import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, Repository } from 'typeorm';
import { ENTITIES } from '../../database/database.config';
import {
    AGENT_RUN_TERMINAL_EVENT,
    type AgentRunTerminalEvent,
} from '../../database/agent-run-terminal.event';
import { AgentRunRepository } from '../../database/repositories/agent-run.repository';
import { TaskRepository } from '../../database/repositories/task.repository';
import { AgentRun } from '../../entities/agent-run.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { FLEET_SESSION_SCHEDULE_LABEL } from '../../tasks-domain/task-session-schedule.port';
import { RecurringTaskFailuresListener } from '../recurring-task-failures.listener';

const USER = '11111111-1111-4111-8111-111111111111';
const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_AGENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ERROR = 'The model account was refused: wrong password';

/**
 * Failing schedules, through the real run and Task tables: the run repository ends a run and
 * raises its event, exactly as the worker does.
 */
describe('RecurringTaskFailuresListener', () => {
    let dataSource: DataSource;
    let taskRows: Repository<Task>;
    let runRows: Repository<AgentRun>;
    let runs: AgentRunRepository;
    let notifications: {
        notifyTaskScheduleFailing: jest.Mock;
        notifyTaskSchedulePaused: jest.Mock;
    };
    let activityLog: { log: jest.Mock };
    let template: Task;
    let fires: number;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        taskRows = dataSource.getRepository(Task);
        runRows = dataSource.getRepository(AgentRun);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await runRows.clear();
        await taskRows.clear();
        fires = 0;
        notifications = {
            notifyTaskScheduleFailing: jest.fn().mockResolvedValue(undefined),
            notifyTaskSchedulePaused: jest.fn().mockResolvedValue(undefined),
        };
        activityLog = { log: jest.fn().mockResolvedValue(undefined) };
        const events = new EventEmitter2();
        runs = new AgentRunRepository(runRows, undefined, events);
        const listener = new RecurringTaskFailuresListener(
            runs,
            new TaskRepository(taskRows),
            notifications as never,
            activityLog as never,
        );
        events.on(AGENT_RUN_TERMINAL_EVENT, (event: AgentRunTerminalEvent) =>
            listener.handleRunTerminal(event),
        );
        template = await saveTask({
            slug: 'T-1',
            title: 'Hourly price check',
            isRecurring: true,
            recurrenceCron: '0 * * * *',
            nextOccurrenceAt: new Date('2027-01-02T10:00:00.000Z'),
        });
    });

    function saveTask(over: Partial<Task>): Promise<Task> {
        return taskRows.save(
            taskRows.create({
                userId: USER,
                status: TaskStatus.TODO,
                createdByType: 'user',
                createdById: USER,
                ...over,
            } as Partial<Task>),
        );
    }

    /** One more fire of the schedule, an hour after the one before. */
    function fire(over: Partial<Task> = {}): Promise<Task> {
        fires += 1;
        return saveTask({
            slug: `T-1-${fires}`,
            title: template.title,
            parentRecurringTaskId: template.id,
            createdAt: new Date(Date.UTC(2027, 0, 1, fires)),
            ...over,
        });
    }

    function startRun(task: Task, over: Partial<AgentRun> = {}): Promise<AgentRun> {
        return runRows.save(
            runRows.create({
                userId: USER,
                agentId: AGENT,
                taskId: task.id,
                triggerKind: 'task',
                status: 'running',
                startedAt: new Date(),
                ...over,
            } as Partial<AgentRun>),
        );
    }

    async function failedFire(): Promise<Task> {
        const task = await fire();
        const run = await startRun(task);
        await runs.markFailed(run.id, ERROR);
        return task;
    }

    const reload = () => taskRows.findOneByOrFail({ id: template.id });

    it('tells the owner once after two failures in a row, with the name and the error', async () => {
        await failedFire();
        expect(notifications.notifyTaskScheduleFailing).not.toHaveBeenCalled();
        const second = await failedFire();
        await failedFire();

        expect(notifications.notifyTaskScheduleFailing).toHaveBeenCalledTimes(1);
        expect(notifications.notifyTaskScheduleFailing).toHaveBeenCalledWith({
            userId: USER,
            templateId: template.id,
            scheduleName: 'Hourly price check',
            failedTaskId: second.id,
            failures: 2,
            pausesAfter: 5,
            error: ERROR,
        });
        const after = await reload();
        expect(after.recurrenceFailureStreak).toBe(3);
        expect(after.recurrencePausedAt).toBeNull();
    });

    it('pauses at the fifth failure in a row, once, and keeps the cadence and the next time', async () => {
        for (let count = 0; count < 5; count += 1) await failedFire();

        const after = await reload();
        expect(after.recurrencePausedAt).toBeInstanceOf(Date);
        expect(after.recurrenceAutoPausedAt).toEqual(after.recurrencePausedAt);
        expect(after.recurrenceLastError).toBe(ERROR);
        expect(after.recurrenceCron).toBe('0 * * * *');
        expect(after.nextOccurrenceAt).toEqual(template.nextOccurrenceAt);
        expect(activityLog.log).toHaveBeenCalledTimes(1);
        expect(activityLog.log.mock.calls[0][0]).toMatchObject({
            userId: USER,
            actionType: 'schedule_auto_paused',
            details: { failures: 5, resourceId: template.id, after: { status: 'paused' } },
        });
        expect(notifications.notifyTaskSchedulePaused).toHaveBeenCalledTimes(1);

        // A run started by hand that fails too changes nothing about the pause.
        await failedFire();
        expect(notifications.notifyTaskSchedulePaused).toHaveBeenCalledTimes(1);
        expect((await reload()).recurrencePausedAt).toEqual(after.recurrencePausedAt);
    });

    it('keeps the reason of its pause when a second try works afterwards', async () => {
        for (let count = 0; count < 4; count += 1) await failedFire();
        const last = await failedFire();
        const retry = await startRun(last, { createdAt: new Date(Date.now() + 60_000) });
        await runs.markCompleted(retry.id, 'done');

        const after = await reload();
        expect(after.recurrenceAutoPausedAt).toBeInstanceOf(Date);
        expect(after.recurrenceFailureStreak).toBe(5);
        expect(after.recurrenceLastError).toBe(ERROR);
    });

    it('starts again at zero after a fire that worked', async () => {
        for (let count = 0; count < 4; count += 1) await failedFire();
        const good = await startRun(await fire());
        await runs.markCompleted(good.id, 'done');
        expect(await reload()).toMatchObject({
            recurrenceFailureStreak: 0,
            recurrenceLastError: null,
        });

        await failedFire();
        expect((await reload()).recurrencePausedAt).toBeNull();
    });

    it('counts one fire once, however many of its runs fail', async () => {
        const task = await fire();
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const run = await startRun(task);
            await runs.markFailed(run.id, ERROR);
        }
        expect((await reload()).recurrenceFailureStreak).toBe(1);
    });

    it('counts the sessions an Agent-session schedule starts on a computer', async () => {
        for (let count = 0; count < 2; count += 1) {
            const task = await fire({ labels: [FLEET_SESSION_SCHEDULE_LABEL] });
            const session = await startRun(task, { triggerKind: 'session' });
            await runs.markFailed(session.id, ERROR);
        }
        expect((await reload()).recurrenceFailureStreak).toBe(2);
        expect(notifications.notifyTaskScheduleFailing).toHaveBeenCalledTimes(1);

        const good = await fire({ labels: [FLEET_SESSION_SCHEDULE_LABEL] });
        const session = await startRun(good, { triggerKind: 'session' });
        await runs.markCompleted(session.id, 'done');
        expect((await reload()).recurrenceFailureStreak).toBe(0);
    });

    describe('with two Agents on the same Task', () => {
        /** Both runs start together, as the dispatcher starts them. */
        async function startBoth(task: Task): Promise<{ bad: AgentRun; good: AgentRun }> {
            const bad = await startRun(task, { agentId: AGENT });
            const good = await startRun(task, { agentId: OTHER_AGENT });
            return { bad, good };
        }

        it('counts the failure of one, whichever ends last', async () => {
            const first = await startBoth(await fire());
            await runs.markFailed(first.bad.id, ERROR);
            await runs.markCompleted(first.good.id, 'done');
            expect((await reload()).recurrenceFailureStreak).toBe(1);

            const second = await startBoth(await fire());
            await runs.markCompleted(second.good.id, 'done');
            await runs.markFailed(second.bad.id, ERROR);
            expect(await reload()).toMatchObject({
                recurrenceFailureStreak: 2,
                recurrenceLastError: ERROR,
            });
            expect(notifications.notifyTaskScheduleFailing).toHaveBeenCalledTimes(1);
        });

        it('pauses after five starts in which the same Agent failed', async () => {
            for (let count = 0; count < 5; count += 1) {
                const { bad, good } = await startBoth(await fire());
                await runs.markFailed(bad.id, ERROR);
                await runs.markCompleted(good.id, 'done');
            }
            expect((await reload()).recurrenceAutoPausedAt).toBeInstanceOf(Date);
            expect(notifications.notifyTaskSchedulePaused).toHaveBeenCalledTimes(1);
        });

        it('starts again at zero once both worked, also when one was cancelled', async () => {
            await failedFire();
            const both = await startBoth(await fire());
            await runs.markCompleted(both.good.id, 'done');
            expect((await reload()).recurrenceFailureStreak).toBe(1);
            await runs.markCompleted(both.bad.id, 'done');
            expect((await reload()).recurrenceFailureStreak).toBe(0);

            await failedFire();
            const oneCancelled = await startBoth(await fire());
            await runs.markCompleted(oneCancelled.good.id, 'done');
            await runs.cancel(oneCancelled.bad.id, USER);
            expect((await reload()).recurrenceFailureStreak).toBe(0);
        });

        it('takes a failure back when a second try of that Agent works', async () => {
            const task = await fire();
            const { bad, good } = await startBoth(task);
            await runs.markFailed(bad.id, ERROR);
            await runs.markCompleted(good.id, 'done');
            const retry = await startRun(task, {
                agentId: AGENT,
                createdAt: new Date(Date.now() + 60_000),
            });
            await runs.markCompleted(retry.id, 'done');
            expect((await reload()).recurrenceFailureStreak).toBe(0);
        });
    });

    it('keeps the failure of a newer start when an older one works late', async () => {
        await failedFire();
        const slow = await startRun(await fire());
        await failedFire();
        await runs.markCompleted(slow.id, 'done');
        expect(await reload()).toMatchObject({
            recurrenceFailureStreak: 1,
            recurrenceLastError: ERROR,
        });
    });

    it('leaves a session somebody opens on a fired Task alone', async () => {
        const session = await startRun(await fire(), { triggerKind: 'session' });
        await runs.markFailed(session.id, ERROR);
        expect((await reload()).recurrenceFailureStreak).toBe(0);
    });

    it('leaves cancelled runs, chat runs and Tasks that do not repeat alone', async () => {
        const cancelled = await startRun(await fire());
        await runs.cancel(cancelled.id, USER);
        const chat = await startRun(await fire(), { triggerKind: 'chat' });
        await runs.markFailed(chat.id, ERROR);
        const plain = await startRun(await saveTask({ slug: 'T-9', title: 'Once' }));
        await runs.markFailed(plain.id, ERROR);

        expect((await reload()).recurrenceFailureStreak).toBe(0);
        expect(notifications.notifyTaskScheduleFailing).not.toHaveBeenCalled();
    });

    it('does not pause a schedule whose last fire is behind it', async () => {
        await taskRows.update(template.id, { nextOccurrenceAt: null });
        for (let count = 0; count < 5; count += 1) await failedFire();
        expect((await reload()).recurrencePausedAt).toBeNull();
        expect(notifications.notifyTaskSchedulePaused).not.toHaveBeenCalled();
    });
});
