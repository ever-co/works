import { DataSource, type Repository } from 'typeorm';
import { ENTITIES } from '../_entities-inventory';
import { Task, TaskPriority, TaskStatus } from '../../entities/task.entity';
import { TaskApprover } from '../../entities/task-approver.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { TaskReviewer } from '../../entities/task-reviewer.entity';
import { TaskRepository } from './task.repository';

/** The Agent page's "Recent Tasks": every Task the Agent takes part in, and no other person's. */
describe('TaskRepository.findByUserIdFiltered with involvedAgentId', () => {
    let dataSource: DataSource;
    let tasks: Repository<Task>;
    let repository: TaskRepository;
    let slugSeq = 0;

    const OWNER = '11111111-1111-4111-8111-111111111111';
    const STRANGER = '22222222-2222-4222-8222-222222222222';
    const WRITER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const EDITOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        tasks = dataSource.getRepository(Task);
        repository = new TaskRepository(tasks);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    async function task(title: string, over: Partial<Task> = {}): Promise<Task> {
        slugSeq += 1;
        return tasks.save(
            tasks.create({
                userId: OWNER,
                slug: `T-${slugSeq}`,
                title,
                status: TaskStatus.TODO,
                priority: TaskPriority.P3,
                createdByType: 'user',
                createdById: OWNER,
                ...over,
            } as Partial<Task>),
        );
    }

    async function assign(taskId: string, assigneeId: string): Promise<void> {
        const rows = dataSource.getRepository(TaskAssignee);
        await rows.save(rows.create({ taskId, assigneeType: 'agent', assigneeId }));
    }

    it('lists what the Agent is assigned to, reviews, approves or owns', async () => {
        const assigned = await task('assigned');
        await assign(assigned.id, WRITER);
        const reviewed = await task('reviewed');
        await assign(reviewed.id, EDITOR);
        const reviewers = dataSource.getRepository(TaskReviewer);
        await reviewers.save(
            reviewers.create({
                taskId: reviewed.id,
                reviewerType: 'agent',
                reviewerId: WRITER,
            } as Partial<TaskReviewer>),
        );
        const approved = await task('approved', { status: TaskStatus.DONE });
        const approvers = dataSource.getRepository(TaskApprover);
        await approvers.save(
            approvers.create({
                taskId: approved.id,
                approverType: 'agent',
                approverId: WRITER,
            } as Partial<TaskApprover>),
        );
        await task('owned', { agentId: WRITER });
        const elsewhere = await task('of another Agent');
        await assign(elsewhere.id, EDITOR);
        const foreign = await task('of another person', { userId: STRANGER });
        await assign(foreign.id, WRITER);

        const { rows, total } = await repository.findByUserIdFiltered(OWNER, {
            involvedAgentId: WRITER,
        });

        expect(rows.map((row) => row.title).sort()).toEqual([
            'approved',
            'assigned',
            'owned',
            'reviewed',
        ]);
        expect(total).toBe(4);
    });
});
