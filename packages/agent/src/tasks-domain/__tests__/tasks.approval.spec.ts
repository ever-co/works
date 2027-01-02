import { NotFoundException } from '@nestjs/common';
import { ActivityActionType } from '../../entities/activity-log.types';
import { TaskStatus, type Task } from '../../entities/task.entity';
import type { TaskApprover } from '../../entities/task-approver.entity';
import { TasksService } from '../tasks.service';
import { httpRefusalOf } from './http-refusal';

const OWNER = 'u-owner';
const APPROVER = 'u-approver';
const READER = 'u-reader';
const SCOPE = { tenantId: 'tenant-1', organizationId: 'org-1' };

function taskInReview(over: Partial<Task> = {}): Task {
    return {
        id: 't1',
        userId: OWNER,
        slug: 'T-1',
        title: 'Publish the price list',
        status: TaskStatus.IN_REVIEW,
        workId: null,
        ...SCOPE,
        ...over,
    } as Task;
}

function approverRow(over: Partial<TaskApprover> = {}): TaskApprover {
    return {
        id: 'row-1',
        taskId: 't1',
        approverType: 'user',
        approverId: APPROVER,
        approvalState: 'pending',
        approvedAt: null,
        ...over,
    } as TaskApprover;
}

function build(task: Task = taskInReview(), rows: TaskApprover[] = [approverRow()]) {
    const tasks = {
        findByIdAndUser: jest.fn(async (_id: string, userId: string) =>
            userId === task.userId ? task : null,
        ),
        findVisibleById: jest.fn().mockResolvedValue(task),
    };
    const assignees = {
        findByTaskId: jest
            .fn()
            .mockResolvedValue([{ id: 'row-a', assigneeType: 'agent', assigneeId: 'a1' }]),
    };
    const reviewers = {
        findByTaskId: jest.fn().mockResolvedValue([
            {
                id: 'row-r',
                reviewerType: 'user',
                reviewerId: 'u-gone',
                reviewState: 'pending',
                reviewedAt: null,
            },
        ]),
        removeForTask: jest.fn().mockResolvedValue(true),
    };
    const approvers = {
        findByTaskId: jest.fn(async () => rows.map((row) => ({ ...row }))),
        setState: jest.fn(async (id: string, state: TaskApprover['approvalState']) => {
            const row = rows.find((candidate) => candidate.id === id);
            if (row) Object.assign(row, { approvalState: state, approvedAt: new Date() });
        }),
        removeForTask: jest.fn(async (_taskId: string, id: string) =>
            rows.some((row) => row.id === id),
        ),
        add: jest.fn(async (row: TaskApprover) => ({ ...row, id: 'row-new' })),
    };
    const activityLog = { log: jest.fn().mockResolvedValue(undefined) };
    const agents = {
        findById: jest.fn().mockResolvedValue({ name: 'Writer' }),
        findByIdAndUser: jest.fn(),
    };
    const notifications = { emit: jest.fn().mockResolvedValue(1) };
    const people = new Map([
        [APPROVER, { username: 'marie', displayName: 'Marie Laurent' }],
        [OWNER, { username: 'omar@example.com', displayName: null }],
    ]);
    const users = { findById: jest.fn(async (id: string) => people.get(id) ?? null) };
    const changed = jest.fn().mockResolvedValue(undefined);
    const manager = { name: 'manager' };
    const domainEvents = {
        transaction: jest.fn((run: (m: unknown) => Promise<unknown>) => run(manager)),
        changed,
    };
    const accessPolicy = { contextFor: jest.fn().mockResolvedValue({}) };
    const none = undefined;
    const dependencies = [
        tasks,
        assignees,
        reviewers,
        approvers,
        {},
        {},
        {},
        {},
        activityLog,
        none,
        agents,
        notifications,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        users,
        none,
        none,
        none,
        none,
        domainEvents,
        accessPolicy,
    ] as unknown as ConstructorParameters<typeof TasksService>;
    const service = new TasksService(...dependencies);
    return { service, approvers, reviewers, activityLog, notifications, changed, manager };
}

describe('TasksService.decideApproval', () => {
    it.each([
        ['approved', ActivityActionType.TASK_APPROVED],
        ['rejected', ActivityActionType.TASK_REJECTED],
    ] as const)('records that the person asked %s the Task', async (decision, actionType) => {
        const { service, approvers, activityLog, changed, manager } = build();

        const answer = await service.decideApproval(APPROVER, 't1', decision, SCOPE);

        expect(answer).toEqual({
            id: 'row-1',
            type: 'user',
            actorId: APPROVER,
            name: 'Marie Laurent',
            state: decision,
            decidedAt: expect.any(Date),
            lastReview: null,
        });
        expect(approvers.setState).toHaveBeenCalledWith(
            'row-1',
            decision,
            't1',
            { decidedVia: 'user' },
            manager,
        );
        expect(changed).toHaveBeenCalledWith(manager, 'task', 't1', 'task.updated', {
            changedFields: ['approvers'],
        });
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({ userId: APPROVER, actionType, ...SCOPE }),
        );
    });

    it.each([
        ['the owner', OWNER],
        ['someone else who reads the Task', READER],
    ])('refuses %s, who was not asked', async (_who, userId) => {
        const { service, approvers, activityLog } = build();

        const refusal = await httpRefusalOf(
            service.decideApproval(userId, 't1', 'approved', SCOPE),
        );

        expect(refusal.getStatus()).toBe(403);
        expect(refusal.getResponse()).toMatchObject({ code: 'TASK_APPROVAL_NOT_ASKED' });
        expect(approvers.setState).not.toHaveBeenCalled();
        expect(activityLog.log).not.toHaveBeenCalled();
    });

    it("never answers an Agent's entry that carries the same id", async () => {
        const { service, approvers } = build(taskInReview(), [
            approverRow({ approverType: 'agent' }),
        ]);

        const refusal = await httpRefusalOf(
            service.decideApproval(APPROVER, 't1', 'approved', SCOPE),
        );

        expect(refusal.getStatus()).toBe(403);
        expect(approvers.setState).not.toHaveBeenCalled();
    });

    it('hides a Task the caller may not read, even from its approver', async () => {
        const { service, approvers } = build();

        await expect(
            service.decideApproval(APPROVER, 't1', 'approved', {
                tenantId: null,
                organizationId: null,
            }),
        ).rejects.toBeInstanceOf(NotFoundException);
        expect(approvers.setState).not.toHaveBeenCalled();
    });

    it.each([TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.DONE])(
        'refuses while the Task is %s',
        async (status) => {
            const { service, approvers } = build(taskInReview({ status }));

            const refusal = await httpRefusalOf(
                service.decideApproval(APPROVER, 't1', 'approved', SCOPE),
            );

            expect(refusal.getStatus()).toBe(409);
            expect(refusal.getResponse()).toMatchObject({ code: 'TASK_NOT_IN_REVIEW' });
            expect(approvers.setState).not.toHaveBeenCalled();
        },
    );

    it('changes an earlier answer, and writes nothing when it stays the same', async () => {
        const { service, approvers, activityLog } = build(taskInReview(), [
            approverRow({ approvalState: 'rejected' }),
        ]);

        await service.decideApproval(APPROVER, 't1', 'rejected', SCOPE);
        expect(approvers.setState).not.toHaveBeenCalled();
        expect(activityLog.log).not.toHaveBeenCalled();

        const answer = await service.decideApproval(APPROVER, 't1', 'approved', SCOPE);
        expect(answer.state).toBe('approved');
        expect(activityLog.log).toHaveBeenCalledTimes(1);
    });
});

describe('TasksService.listPeople', () => {
    it('names everyone for a reader, and gives no e-mail and no name for a deleted account', async () => {
        const { service } = build(taskInReview(), [
            approverRow(),
            approverRow({ id: 'row-2', approverId: OWNER }),
        ]);

        const people = await service.listPeople(READER, 't1', SCOPE);

        expect(people).toEqual({
            assignees: [{ id: 'row-a', type: 'agent', actorId: 'a1', name: 'Writer' }],
            reviewers: [
                {
                    id: 'row-r',
                    type: 'user',
                    actorId: 'u-gone',
                    name: null,
                    state: 'pending',
                    decidedAt: null,
                    feedback: null,
                },
            ],
            approvers: [
                expect.objectContaining({ actorId: APPROVER, name: 'Marie Laurent' }),
                expect.objectContaining({ actorId: OWNER, name: null }),
            ],
        });
        expect(JSON.stringify(people)).not.toContain('example.com');
    });
});

describe('TasksService: taking people off a Task', () => {
    it('removes an approver for the owner', async () => {
        const { service, approvers, activityLog, changed, manager } = build();

        await expect(service.removeApprover(OWNER, 't1', 'row-1', SCOPE)).resolves.toEqual({
            deleted: true,
        });

        expect(approvers.removeForTask).toHaveBeenCalledWith('t1', 'row-1', manager);
        expect(changed).toHaveBeenCalledWith(manager, 'task', 't1', 'task.updated', {
            changedFields: ['approvers'],
        });
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({ actionType: ActivityActionType.TASK_APPROVER_REMOVED }),
        );
    });

    it('removes a reviewer for the owner', async () => {
        const { service, reviewers, activityLog } = build();

        await expect(service.removeReviewer(OWNER, 't1', 'row-r', SCOPE)).resolves.toEqual({
            deleted: true,
        });

        expect(reviewers.removeForTask).toHaveBeenCalledWith('t1', 'row-r', expect.anything());
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({ actionType: ActivityActionType.TASK_REVIEWER_REMOVED }),
        );
    });

    it('answers 404 for an entry the Task does not have, and for anyone but the owner', async () => {
        const { service, approvers, reviewers } = build();

        await expect(
            service.removeApprover(OWNER, 't1', 'row-other', SCOPE),
        ).rejects.toBeInstanceOf(NotFoundException);
        await expect(
            service.removeReviewer(OWNER, 't1', 'row-other', SCOPE),
        ).rejects.toBeInstanceOf(NotFoundException);
        await expect(service.removeApprover(APPROVER, 't1', 'row-1', SCOPE)).rejects.toBeInstanceOf(
            NotFoundException,
        );
        expect(approvers.removeForTask).not.toHaveBeenCalled();
        expect(reviewers.removeForTask).not.toHaveBeenCalled();
    });
});
