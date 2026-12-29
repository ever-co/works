import { DataSource, Repository } from 'typeorm';
import { ENTITIES } from '../../database/database.config';
import {
    TaskApproverRepository,
    TaskAssigneeRepository,
    TaskAttachmentRepository,
    TaskReviewerRepository,
} from '../../database/repositories/task-side.repositories';
import { TaskRepository } from '../../database/repositories/task.repository';
import { TaskApprover } from '../../entities/task-approver.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { TaskAttachment } from '../../entities/task-attachment.entity';
import { TaskReviewer } from '../../entities/task-reviewer.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { TaskRecurrenceDispatcherService } from '../task-recurrence-dispatcher.service';
import { TasksService } from '../tasks.service';

const OLGA = '11111111-1111-4111-8111-111111111111';
const PETER = '22222222-2222-4222-8222-222222222222';
const MAX = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PRICE_RULES = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const LAST_LIST = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** Every way a recurring Task gets a copy, on the real tables beside a Task. */
describe('the copies of a recurring Task', () => {
    let dataSource: DataSource;
    let tables: {
        tasks: Repository<Task>;
        assignees: Repository<TaskAssignee>;
        reviewers: Repository<TaskReviewer>;
        approvers: Repository<TaskApprover>;
        attachments: Repository<TaskAttachment>;
    };
    let approvers: TaskApproverRepository;
    let service: TasksService;
    let dispatcher: TaskRecurrenceDispatcherService;
    let template: Task;
    /** What stood beside the copy at the moment its run was started. */
    let atDispatch: { approvers: number; reviewers: number; files: number } | null;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        tables = {
            tasks: dataSource.getRepository(Task),
            assignees: dataSource.getRepository(TaskAssignee),
            reviewers: dataSource.getRepository(TaskReviewer),
            approvers: dataSource.getRepository(TaskApprover),
            attachments: dataSource.getRepository(TaskAttachment),
        };
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        for (const table of Object.values(tables)) await table.clear();
        atDispatch = null;
        const transitions = {
            dispatchAgentRun: jest.fn(async ({ id: taskId }: Task) => {
                atDispatch = {
                    approvers: await tables.approvers.countBy({ taskId }),
                    reviewers: await tables.reviewers.countBy({ taskId }),
                    files: await tables.attachments.countBy({ taskId }),
                };
                return { runId: 'run-1', dispatched: true, parked: false };
            }),
        } as never;
        const tasks = new TaskRepository(tables.tasks);
        const assignees = new TaskAssigneeRepository(tables.assignees);
        const reviewers = new TaskReviewerRepository(tables.reviewers);
        const attachments = new TaskAttachmentRepository(tables.attachments);
        const counter = { nextSlug: jest.fn().mockResolvedValue(2) } as never;
        const unused = undefined as never;
        approvers = new TaskApproverRepository(tables.approvers);
        service = new TasksService(
            tasks,
            assignees,
            reviewers,
            approvers,
            unused,
            unused,
            counter,
            transitions,
            unused,
            attachments,
        );
        dispatcher = new TaskRecurrenceDispatcherService(
            tasks,
            counter,
            unused,
            assignees,
            transitions,
            unused,
            unused,
            unused,
            unused,
            approvers,
            reviewers,
            attachments,
        );

        template = await tables.tasks.save(
            tables.tasks.create({
                userId: OLGA,
                slug: 'T-1',
                title: 'Weekly price list',
                status: TaskStatus.TODO,
                createdByType: 'user',
                createdById: OLGA,
                agentId: MAX,
                requireAllApprovers: true,
                isRecurring: true,
                recurrenceCron: '0 9 * * 1',
                recurrenceTimezone: 'UTC',
                nextOccurrenceAt: new Date('2026-01-05T09:00:00Z'),
            }),
        );
        const taskId = template.id;
        await tables.approvers.save({
            taskId,
            approverType: 'user',
            approverId: OLGA,
            approvalState: 'approved',
            approvedAt: new Date('2026-01-01T00:00:00Z'),
        });
        await tables.reviewers.save({ taskId, reviewerType: 'user', reviewerId: PETER });
        await tables.attachments.save({
            taskId,
            uploadId: PRICE_RULES,
            role: 'initial',
            filename: 'price-rules.pdf',
        });
        await tables.attachments.save({ taskId, uploadId: LAST_LIST, role: 'result' });
    });

    const byTheClock = async () => {
        const summary = await dispatcher.dispatchDue();
        return summary.entries[0].instanceId as string;
    };
    const byRunNow = async () => (await service.runRecurringNow(OLGA, template.id)).instanceId;
    const byDuplicate = async () => (await service.duplicateRecurrence(OLGA, template.id)).id;

    it.each([
        ['a scheduled fire', byTheClock],
        ['Run now', byRunNow],
        ['Duplicate', byDuplicate],
    ])('have its approvers, reviewers and files after %s', async (_name, makeCopy) => {
        const taskId = await makeCopy();

        const asked = await tables.approvers.findBy({ taskId });
        expect(asked).toEqual([
            expect.objectContaining({
                approverType: 'user',
                approverId: OLGA,
                approvalState: 'pending',
                approvedAt: null,
            }),
        ]);
        // The gate before Done: the approval of the template is not one of the copy.
        expect(await approvers.allApproved(taskId)).toBe(false);
        expect(await tables.reviewers.findBy({ taskId })).toEqual([
            expect.objectContaining({ reviewerType: 'user', reviewerId: PETER }),
        ]);
        expect(await tables.attachments.findBy({ taskId })).toEqual([
            expect.objectContaining({
                uploadId: PRICE_RULES,
                role: 'initial',
                filename: 'price-rules.pdf',
            }),
        ]);
    });

    it.each([
        ['a scheduled fire', byTheClock],
        ['Run now', byRunNow],
    ])('have them before the run of %s starts', async (_name, makeCopy) => {
        await makeCopy();
        expect(atDispatch).toEqual({ approvers: 1, reviewers: 1, files: 1 });
    });

    it('is not made when its approver cannot be written', async () => {
        jest.spyOn(approvers, 'add').mockRejectedValue(new Error('disk full'));

        const summary = await dispatcher.dispatchDue();

        expect(summary).toMatchObject({ spawned: 0, failed: 1 });
        expect(await tables.tasks.countBy({ parentRecurringTaskId: template.id })).toBe(0);
        expect(atDispatch).toBeNull();
    });

    it('still works without a file that cannot be taken over', async () => {
        jest.spyOn(TaskAttachmentRepository.prototype, 'add').mockRejectedValueOnce(
            new Error('disk full'),
        );

        const summary = await dispatcher.dispatchDue();

        expect(summary.spawned).toBe(1);
        expect(atDispatch).toEqual({ approvers: 1, reviewers: 1, files: 0 });
    });
});
