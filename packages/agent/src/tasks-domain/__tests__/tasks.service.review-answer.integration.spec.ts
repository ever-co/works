import { randomUUID } from 'crypto';
import { DataSource, type ObjectLiteral, type Repository } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import {
    TaskApproverRepository,
    TaskReviewerRepository,
} from '../../database/repositories/task-side.repositories';
import { TaskReviewRejectionRepository } from '../../database/repositories/task-review-rejection.repository';
import { TaskRepository } from '../../database/repositories/task.repository';
import { UserRepository } from '../../database/repositories/user.repository';
import { Task, TaskStatus } from '../../entities/task.entity';
import { TaskApprover } from '../../entities/task-approver.entity';
import { TaskReviewRejection } from '../../entities/task-review-rejection.entity';
import { TaskReviewer } from '../../entities/task-reviewer.entity';
import { Tenant } from '../../entities/tenant.entity';
import { User } from '../../entities/user.entity';
import { TaskReviewRejectionService } from '../task-review-rejection.service';
import { TaskTransitionService } from '../task-transition.service';
import { TasksService } from '../tasks.service';
import { httpRefusalOf } from './http-refusal';

const flush = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Paula owns the Task and asked Mateo to review it. */
describe('the review of a person', () => {
    let dataSource: DataSource;
    let tasks: TasksService;
    let transitions: TaskTransitionService;
    let feedback: TaskReviewRejectionRepository;
    let paula: string;
    let mateo: string;
    let task: Task;
    let scope: { tenantId: string; organizationId: string };
    const notifications = { emit: jest.fn().mockResolvedValue(1) };
    const activityLog = { log: jest.fn().mockResolvedValue(undefined) };

    const repo = <T extends ObjectLiteral>(entity: new () => T): Repository<T> =>
        dataSource.getRepository(entity);
    const save = <T extends ObjectLiteral>(entity: new () => T, row: object): Promise<T> =>
        repo(entity).save(repo(entity).create(row as T));
    const newUser = async (username: string) => {
        const email = `${username}-${randomUUID().slice(0, 8)}@example.com`;
        const user = await save(User, { username, email, password: 'x', isActive: true });
        return user.id;
    };
    const review = () => repo(TaskReviewer).findOneByOrFail({ taskId: task.id, reviewerId: mateo });
    const answer = (state: 'approved' | 'requested-changes', words?: string) =>
        tasks.answerReview(mateo, task.id, { state, feedback: words }, scope);
    const move = async (to: TaskStatus) => {
        const current = await repo(Task).findOneByOrFail({ id: task.id });
        await transitions.transition(current, to);
        await flush();
    };
    const asked = () =>
        notifications.emit.mock.calls.filter(([event]) => event === 'task_approval_requested');

    beforeEach(async () => {
        jest.clearAllMocks();
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        paula = await newUser('paula');
        mateo = await newUser('mateo');
        const tenant = await save(Tenant, {
            ownerUserId: paula,
            slug: 'acme',
            displayName: 'Acme',
        });
        scope = { tenantId: tenant.id, organizationId: randomUUID() };
        task = await save(Task, {
            ...scope,
            userId: paula,
            slug: 'T-1',
            title: 'Price list',
            status: TaskStatus.IN_REVIEW,
            createdByType: 'user',
            createdById: paula,
        });
        await save(TaskReviewer, { taskId: task.id, reviewerType: 'user', reviewerId: mateo });

        const taskRows = new TaskRepository(repo(Task));
        const reviewers = new TaskReviewerRepository(repo(TaskReviewer));
        const approvers = new TaskApproverRepository(repo(TaskApprover));
        feedback = new TaskReviewRejectionRepository(repo(TaskReviewRejection));
        const moving: unknown[] = [];
        moving[0] = taskRows;
        moving[1] = { findByTaskId: async () => [], findTasksBlockedBy: async () => [] };
        moving[2] = approvers;
        moving[6] = notifications;
        moving[19] = reviewers;
        transitions = new TaskTransitionService(
            ...(moving as ConstructorParameters<typeof TaskTransitionService>),
        );
        const dependencies: unknown[] = [];
        dependencies[0] = taskRows;
        dependencies[1] = { findByTaskId: async () => [] };
        dependencies[2] = reviewers;
        dependencies[3] = approvers;
        dependencies[7] = transitions;
        dependencies[8] = activityLog;
        dependencies[11] = notifications;
        dependencies[19] = new UserRepository(repo(User));
        dependencies[25] = { contextFor: async () => ({}) };
        dependencies[28] = new TaskReviewRejectionService(
            taskRows,
            feedback,
            reviewers,
            undefined as never,
        );
        tasks = new TasksService(...(dependencies as ConstructorParameters<typeof TasksService>));
        jest.spyOn(taskRows, 'findVisibleById').mockImplementation((id) =>
            repo(Task).findOneBy({ id }),
        );
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('keeps "looks good" with its time, and says so in the history', async () => {
        await expect(answer('approved')).resolves.toMatchObject({
            actorId: mateo,
            name: 'mateo',
            state: 'approved',
            feedback: null,
        });

        expect(await review()).toMatchObject({
            reviewState: 'approved',
            reviewedAt: expect.any(Date),
        });
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: mateo,
                details: expect.objectContaining({ action: 'task.review_approved' }),
            }),
        );
    });

    it('gives what to change to the next run, to the panel and to the owner', async () => {
        await answer('requested-changes', '  The prices are without tax.  ');

        const open = await feedback.findPendingForTask(task.id);
        expect(open.map((row) => [row.reviewerUserId, row.feedback])).toEqual([
            [mateo, 'The prices are without tax.'],
        ]);
        const { reviewers } = await tasks.listPeople(paula, task.id, scope);
        expect(reviewers[0]).toMatchObject({
            state: 'requested-changes',
            feedback: 'The prices are without tax.',
        });
        expect(notifications.emit).toHaveBeenCalledWith(
            'task_changes_requested',
            expect.objectContaining({ taskId: task.id, actorUserId: mateo }),
            [paula],
        );
    });

    it('takes the request back when the reviewer is content after all', async () => {
        await answer('requested-changes', 'The prices are without tax.');
        await answer('approved');

        expect(await feedback.findPendingForTask(task.id)).toEqual([]);
        expect(await feedback.hasOpenForTask(task.id)).toBe(false);
        const { reviewers } = await tasks.listPeople(paula, task.id, scope);
        expect(reviewers[0]).toMatchObject({ state: 'approved', feedback: null });
    });

    it('refuses anyone who was not asked, the owner included, and a Task not in review', async () => {
        const notAsked = await httpRefusalOf(
            tasks.answerReview(paula, task.id, { state: 'approved' }, scope),
        );
        expect(notAsked.getStatus()).toBe(403);
        expect(notAsked.getResponse()).toMatchObject({ code: 'TASK_REVIEW_NOT_ASKED' });

        await repo(Task).update(task.id, { status: TaskStatus.DONE });
        const closed = await httpRefusalOf(answer('approved'));
        expect(closed.getStatus()).toBe(409);
        expect(closed.getResponse()).toMatchObject({ code: 'TASK_NOT_IN_REVIEW' });
        expect((await review()).reviewState).toBe('pending');
    });

    it('asks again when the Task went back to work and returns', async () => {
        await answer('approved');
        await move(TaskStatus.IN_PROGRESS);
        expect(await review()).toMatchObject({ reviewState: 'pending', reviewedAt: null });
        expect(asked()).toEqual([]);

        await move(TaskStatus.IN_REVIEW);
        expect(asked()).toEqual([
            [
                'task_approval_requested',
                expect.objectContaining({ extra: { ask: 'review' } }),
                [mateo],
            ],
        ]);
    });

    it('keeps what to change readable until the Task is in review again', async () => {
        await answer('requested-changes', 'The prices are without tax.');
        await move(TaskStatus.IN_PROGRESS);
        expect((await review()).reviewState).toBe('requested-changes');

        await move(TaskStatus.IN_REVIEW);
        expect((await review()).reviewState).toBe('pending');
    });

    it('says who moved the Task, and that the platform did when nobody did', async () => {
        await tasks.transition(paula, task.id, TaskStatus.IN_PROGRESS, {}, scope);
        await flush();
        const byPaula = expect.objectContaining({ actorUserId: paula, toStatus: 'in_progress' });
        expect(notifications.emit).toHaveBeenCalledWith('task_status_changed', byPaula);

        await move(TaskStatus.IN_REVIEW);
        const automatic = expect.objectContaining({ isAutomatic: true, toStatus: 'in_review' });
        expect(notifications.emit).toHaveBeenCalledWith('task_status_changed', automatic);
        expect(notifications.emit).toHaveBeenCalledWith('task_approval_requested', automatic, [
            mateo,
        ]);
    });

    it('tells a person who reviews and approves once', async () => {
        await save(TaskApprover, { taskId: task.id, approverType: 'user', approverId: mateo });
        await move(TaskStatus.IN_PROGRESS);
        await move(TaskStatus.IN_REVIEW);

        expect(asked()).toHaveLength(1);
        expect(asked()[0][2]).toEqual([mateo]);
    });
});
