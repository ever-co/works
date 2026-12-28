import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { ENTITIES } from '../../database/database.config';
import { TaskAssigneeRepository } from '../../database/repositories/task-side.repositories';
import { TaskRepository } from '../../database/repositories/task.repository';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { TasksService } from '../tasks.service';
import { recurringCopyTitle } from '../recurrence';

const USER = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';
const MAX = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NORA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RETIRED = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** AW-10 FR-20 / FR-21 on the real Task tables: a paused copy, and another Agent. */
describe('TasksService: duplicate and reassign a recurring Task', () => {
    let dataSource: DataSource;
    let taskRows: Repository<Task>;
    let assigneeRows: Repository<TaskAssignee>;
    let service: TasksService;
    let template: Task;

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
        assigneeRows = dataSource.getRepository(TaskAssignee);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await assigneeRows.clear();
        await taskRows.clear();
        const names: Record<string, string> = { [MAX]: 'Max', [NORA]: 'Nora', [RETIRED]: 'Old' };
        const agents = {
            findByIdAndUser: jest.fn(async (id: string, userId: string) => {
                const isMine = userId === USER && Boolean(names[id]);
                const status = id === RETIRED ? 'archived' : 'active';
                return isMine ? { id, name: names[id], status } : null;
            }),
        };
        const unused = null as never;
        service = new TasksService(
            new TaskRepository(taskRows),
            new TaskAssigneeRepository(assigneeRows),
            unused,
            unused,
            unused,
            unused,
            { nextSlug: jest.fn().mockResolvedValue(2) } as never,
            unused,
            undefined,
            undefined,
            agents as never,
        );
        template = await taskRows.save(
            taskRows.create({
                userId: USER,
                slug: 'T-1',
                title: 'Hourly price check',
                description: 'Compare the prices and tell me what moved.',
                status: TaskStatus.TODO,
                createdByType: 'agent',
                createdById: MAX,
                visibility: 'private',
                agentId: MAX,
                acceptanceChecks: [{ kind: 'test', name: 'prices' }] as never,
                isRecurring: true,
                recurrenceCron: '0 * * * *',
                recurrenceTimezone: 'Europe/Berlin',
                nextOccurrenceAt: new Date('2027-01-01T10:00:00Z'),
                recurrenceEndsAt: new Date('2020-01-01T00:00:00Z'),
                recurrenceMaxOccurrences: 10,
                recurrenceOccurredCount: 4,
                recurrenceMaxOpenInstances: 2,
                recurrenceFailureStreak: 5,
                recurrenceLastError: 'wrong password',
            }),
        );
        await assigneeRows.save({ taskId: template.id, assigneeType: 'agent', assigneeId: MAX });
        await assigneeRows.save({ taskId: template.id, assigneeType: 'user', assigneeId: USER });
    });

    const agentsOf = async (taskId: string) => {
        const rows = await assigneeRows.find({ where: { taskId, assigneeType: 'agent' } });
        return rows.map((row) => row.assigneeId);
    };

    it('makes a paused copy with the instructions and options, without the history', async () => {
        const { id } = await service.duplicateRecurrence(USER, template.id);
        const copy = await taskRows.findOneByOrFail({ id });
        expect(copy).toMatchObject({
            slug: 'T-2',
            title: 'Hourly price check (copy)',
            description: template.description,
            acceptanceChecks: template.acceptanceChecks,
            visibility: 'private',
            agentId: MAX,
            createdByType: 'user',
            createdById: USER,
            isRecurring: true,
            parentRecurringTaskId: null,
            recurrenceCron: '0 * * * *',
            recurrenceTimezone: 'Europe/Berlin',
            recurrenceEndsAt: null,
            recurrenceMaxOccurrences: 10,
            recurrenceOccurredCount: 0,
            recurrenceMaxOpenInstances: 2,
            recurrenceFailureStreak: 0,
            recurrenceLastError: null,
        });
        expect(copy.recurrencePausedAt).toBeInstanceOf(Date);
        expect(copy.nextOccurrenceAt!.getTime()).toBeGreaterThan(Date.now());
        expect(await agentsOf(id)).toEqual([MAX]);
        expect(await assigneeRows.countBy({ taskId: id })).toBe(2);
        await expect(service.duplicateRecurrence(STRANGER, template.id)).rejects.toBeInstanceOf(
            NotFoundException,
        );
    });

    it('answers with the copy when its other Teams cannot be read', async () => {
        const getState = jest.fn().mockRejectedValue(new Error('connection lost'));
        Object.assign(service, { visibility: { getState } });
        const { id } = await service.duplicateRecurrence(USER, template.id);
        expect(getState).toHaveBeenCalledWith('task', template.id);
        expect(await taskRows.countBy({ id })).toBe(1);
    });

    it('keeps the name of a copy inside the 200 characters a Task may have', () => {
        expect(recurringCopyTitle('a'.repeat(200))).toHaveLength(200);
        expect(recurringCopyTitle('a'.repeat(200))).toMatch(/a \(copy\)$/);
    });

    it('hands the schedule to another Agent and leaves everything else as it was', async () => {
        const moved = await service.reassignRecurrence(USER, template.id, NORA);
        expect(moved).toEqual({ changed: true, previousAgentIds: [MAX], agentName: 'Nora' });
        expect(await agentsOf(template.id)).toEqual([NORA]);
        const after = await taskRows.findOneByOrFail({ id: template.id });
        expect(after).toMatchObject({
            agentId: NORA,
            title: template.title,
            recurrenceCron: template.recurrenceCron,
            nextOccurrenceAt: template.nextOccurrenceAt,
        });
        expect(await assigneeRows.countBy({ taskId: template.id, assigneeType: 'user' })).toBe(1);

        const again = await service.reassignRecurrence(USER, template.id, NORA);
        expect(again.changed).toBe(false);
    });

    it('refuses an archived Agent and one the owner cannot reach', async () => {
        const archived = service.reassignRecurrence(USER, template.id, RETIRED);
        await expect(archived).rejects.toBeInstanceOf(ConflictException);
        await expect(archived).rejects.toMatchObject({ response: { code: 'AGENT_ARCHIVED' } });
        const unknown = service.reassignRecurrence(USER, template.id, STRANGER);
        await expect(unknown).rejects.toBeInstanceOf(NotFoundException);
        expect(await agentsOf(template.id)).toEqual([MAX]);
    });
});
