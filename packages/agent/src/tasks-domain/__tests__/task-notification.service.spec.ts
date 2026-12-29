import { TaskNotificationService } from '../task-notification.service';
import {
    NotificationCategory,
    NotificationType,
    type CreateNotificationDto,
} from '../../entities/notification.types';

describe('TaskNotificationService', () => {
    let watchers: any;
    let notifications: any;
    let svc: TaskNotificationService;

    beforeEach(() => {
        watchers = { findByTaskId: jest.fn().mockResolvedValue([]) };
        notifications = { create: jest.fn().mockResolvedValue({}) };
        svc = new TaskNotificationService(watchers, notifications);
    });

    it('returns 0 when there are no recipients (no watchers, no explicit list)', async () => {
        const sent = await svc.emit('task_assigned', {
            taskId: 't1',
            taskSlug: 'T-1',
            taskTitle: 'Hi',
        });
        expect(sent).toBe(0);
        expect(notifications.create).not.toHaveBeenCalled();
    });

    it('emits to explicit recipient list', async () => {
        const sent = await svc.emit(
            'task_assigned',
            { taskId: 't1', taskSlug: 'T-1', taskTitle: 'Hi', actorUserId: 'u-actor' },
            ['u-target'],
        );
        expect(sent).toBe(1);
        expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: 'u-target',
                category: NotificationCategory.TASK,
                type: NotificationType.INFO,
                title: expect.stringContaining('Assigned: T-1'),
                actionUrl: '/tasks/t1',
            }),
        );
    });

    describe('who did it', () => {
        const assigned = { taskId: 't1', taskSlug: 'T-1', taskTitle: 'Price page' };
        const marieId = '1a2b3c4d-0000-4000-8000-000000000001';

        async function messageOf(
            context: Record<string, unknown>,
            findById: jest.Mock,
        ): Promise<string> {
            const naming = new TaskNotificationService(watchers, notifications, undefined, {
                findById,
            } as never);
            await naming.emit('task_assigned', { ...assigned, ...context }, ['u-paul', 'u-lena']);
            return notifications.create.mock.calls[0][0].message;
        }

        it('writes the name of the person, read once for every recipient', async () => {
            const findById = jest.fn().mockResolvedValue({ username: 'marie', displayName: null });

            expect(await messageOf({ actorUserId: marieId }, findById)).toBe(
                'marie assigned you to "Price page".',
            );
            expect(findById).toHaveBeenCalledTimes(1);
            expect(notifications.create).toHaveBeenCalledTimes(2);
        });

        it.each([
            ['a deleted account', jest.fn().mockResolvedValue(null)],
            ['a failed read', jest.fn().mockRejectedValue(new Error('down'))],
            [
                'an account whose only name is its e-mail',
                jest.fn().mockResolvedValue({ username: 'marie@example.com' }),
            ],
        ])('writes "Someone" for %s and keeps the id in the extra data', async (_who, findById) => {
            expect(await messageOf({ actorUserId: marieId }, findById)).toBe(
                'Someone assigned you to "Price page".',
            );
            expect(notifications.create.mock.calls[0][0].metadata.actorUserId).toBe(marieId);
        });

        it('keeps the short name of an Agent, without reading an account', async () => {
            const findById = jest.fn();

            expect(
                await messageOf({ actorUserId: marieId, actorAgentSlug: 'writer' }, findById),
            ).toBe('Agent @writer assigned you to "Price page".');
            expect(findById).not.toHaveBeenCalled();
        });
    });

    describe('who moved it', () => {
        const move = {
            taskId: 't1',
            taskSlug: 'T-1',
            taskTitle: 'Price list',
            fromStatus: 'todo',
            toStatus: 'done',
        };
        const users = { findById: async () => ({ username: 'greta' }) };
        const agents = { findById: async () => ({ name: 'Critic' }) };

        async function messagesOf(
            event: 'task_status_changed' | 'task_blocked' | 'task_approval_requested',
            context: Record<string, unknown>,
        ): Promise<string[]> {
            const naming = new TaskNotificationService(
                watchers,
                notifications,
                undefined,
                users as never,
                agents as never,
            );
            await naming.emit(event, { ...move, ...context }, ['emil', 'greta']);
            return notifications.create.mock.calls.map(([sent]: any[]) => sent.message);
        }

        it('writes the name, and "You" to the person themselves', async () => {
            expect(await messagesOf('task_status_changed', { actorUserId: 'greta' })).toEqual([
                'greta moved "Price list" from todo to done.',
                'You moved "Price list" from todo to done.',
            ]);
        });

        it('has a sentence to translate for the others and one for the person themselves', async () => {
            await messagesOf('task_status_changed', { actorUserId: 'greta' });

            const [toEmil, toGreta] = notifications.create.mock.calls.map(
                ([sent]: any[]) => sent.metadata.text,
            );
            expect(toEmil).toMatchObject({ message: 'taskMoved', values: { actor: 'greta' } });
            expect(toGreta).toMatchObject({ title: 'taskMoved', message: 'taskMovedByYou' });
        });

        it.each([
            ['task_status_changed', { isAutomatic: true }, 'taskMovedAutomatically'],
            ['task_blocked', { actorUserId: 'emil' }, 'taskBlockedByYou'],
            ['task_blocked', { actorUserId: 'greta' }, 'taskBlockedBy'],
            ['task_approval_requested', { actorUserId: 'emil' }, 'taskApprovalByYou'],
            ['task_approval_requested', { actorUserId: 'greta' }, 'taskApprovalBy'],
        ] as const)('can be translated for %s with %j', async (event, context, message) => {
            await messagesOf(event, context);

            expect(notifications.create.mock.calls[0][0].metadata.text.message).toBe(message);
        });

        it('has "An Agent" translated with its sentence', async () => {
            await messagesOf('task_status_changed', { isByAgent: true });

            expect(notifications.create.mock.calls[0][0].metadata.text).toMatchObject({
                message: 'taskMoved',
                values: { actor: { phrase: 'anAgent' } },
            });
        });

        it.each([
            ['an Agent', { actorAgentId: 'a1' }, 'Critic moved "Price list" from todo to done.'],
            [
                'an Agent nobody knows',
                { isByAgent: true },
                'An Agent moved "Price list" from todo to done.',
            ],
            [
                'the platform',
                { isAutomatic: true },
                '"Price list" was moved from todo to done automatically.',
            ],
        ])('says that %s did it', async (_who, context, message) => {
            const [first] = await messagesOf('task_status_changed', context);
            expect(first).toBe(message);
        });

        it('names them also when the Task is blocked or waits for an approval', async () => {
            const [blocked] = await messagesOf('task_blocked', { actorAgentId: 'a1' });
            expect(blocked).toBe('Critic moved "Price list" to blocked.');
            notifications.create.mockClear();

            const [waiting] = await messagesOf('task_approval_requested', {
                actorUserId: 'greta',
                toStatus: 'in_review',
            });
            expect(waiting).toBe(
                'greta moved "Price list" to review. It waits for you to approve or reject it.',
            );
        });
    });

    it('tells only the person mentioned, once for each message', async () => {
        watchers.findByTaskId.mockResolvedValue([{ userId: 'u-watcher' }]);
        const mention = (messageId: string) =>
            svc.emit(
                'task_mentioned',
                {
                    taskId: 't1',
                    taskSlug: 'T-1',
                    taskTitle: 'Price table',
                    actorUserId: 'u-marie',
                    extra: { messageId },
                },
                ['u-paul'],
            );

        await mention('m1');
        await mention('m2');

        const calls: Array<[CreateNotificationDto]> = notifications.create.mock.calls;
        const sent = calls.map(([notice]) => notice);
        expect(sent.map((notice) => [notice.userId, notice.deduplicationKey])).toEqual([
            ['u-paul', 'task:t1:task_mentioned:message:m1'],
            ['u-paul', 'task:t1:task_mentioned:message:m2'],
        ]);
        expect(sent[0].metadata).toMatchObject({ messageId: 'm1', actorUserId: 'u-marie' });
    });

    it('asks only the approvers for their approval, never the watchers', async () => {
        watchers.findByTaskId.mockResolvedValue([{ userId: 'u-watcher' }]);

        const sent = await svc.emit(
            'task_approval_requested',
            { taskId: 't1', taskSlug: 'T-1', taskTitle: 'Price list' },
            ['u-approver'],
        );

        expect(sent).toBe(1);
        expect(notifications.create).toHaveBeenCalledTimes(1);
        expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: 'u-approver',
                type: NotificationType.WARNING,
                title: 'T-1 waits for your approval',
                message: '"Price list" is in review and waits for you to approve or reject it.',
                actionUrl: '/tasks/t1',
            }),
        );
    });

    it('leaves out the person who was just told about the same move', async () => {
        watchers.findByTaskId.mockResolvedValueOnce([
            { userId: 'u-owner' },
            { userId: 'u-watcher' },
        ]);

        const sent = await svc.emit('task_status_changed', {
            taskId: 't1',
            taskSlug: 'T-1',
            taskTitle: 'Hi',
            fromStatus: 'in_progress',
            toStatus: 'in_review',
            alreadyToldUserId: 'u-owner',
        });

        expect(sent).toBe(1);
        expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'u-watcher' }),
        );
    });

    it('unions watchers + explicit recipients and dedupes', async () => {
        watchers.findByTaskId.mockResolvedValueOnce([
            { userId: 'u-watcher' },
            { userId: 'u-shared' },
        ]);
        const sent = await svc.emit(
            'task_status_changed',
            {
                taskId: 't1',
                taskSlug: 'T-1',
                taskTitle: 'Hi',
                fromStatus: 'todo',
                toStatus: 'in_progress',
            },
            ['u-shared', 'u-explicit'],
        );
        expect(sent).toBe(3);
        const userIds = notifications.create.mock.calls.map((c: any[]) => c[0].userId).sort();
        expect(userIds).toEqual(['u-explicit', 'u-shared', 'u-watcher']);
    });

    it('uses the correct NotificationType per event', async () => {
        watchers.findByTaskId.mockResolvedValueOnce([{ userId: 'u' }]);
        await svc.emit('task_blocked', { taskId: 't', taskSlug: 'T-1', taskTitle: 'x' });
        expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({ type: NotificationType.WARNING }),
        );
    });

    it('attaches a dedupKey scoped to (task, event, discriminator)', async () => {
        // Review-fix C7 (and second-pass test sync): the dedup key
        // now includes a per-event discriminator so a second event of
        // the same type isn't silently swallowed. For task_mentioned
        // the discriminator is actorAgentSlug || actorUserId || ''.
        // Pass an actor here so the discriminator is non-empty.
        await svc.emit(
            'task_mentioned',
            { taskId: 't1', taskSlug: 'T-1', taskTitle: 'Hi', actorAgentSlug: 'ceo' },
            ['u'],
        );
        expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({ deduplicationKey: 'task:t1:task_mentioned:ceo' }),
        );
    });

    it('discriminator differs between two firings of the same event-type so neither is silently dedupped', async () => {
        // Review-fix C7 — regression: previously dedup key was
        // constant per (task, event), so a second status_changed
        // (e.g. todo→in_progress, then in_progress→done) got
        // swallowed by NotificationService.create's existing-row
        // dedup. Now the from→to pair distinguishes them.
        await svc.emit(
            'task_status_changed',
            {
                taskId: 't1',
                taskSlug: 'T-1',
                taskTitle: 'Hi',
                fromStatus: 'todo',
                toStatus: 'in_progress',
            },
            ['u'],
        );
        await svc.emit(
            'task_status_changed',
            {
                taskId: 't1',
                taskSlug: 'T-1',
                taskTitle: 'Hi',
                fromStatus: 'in_progress',
                toStatus: 'done',
            },
            ['u'],
        );
        const keys = notifications.create.mock.calls.map((c: any) => c[0]?.deduplicationKey);
        expect(keys).toContain('task:t1:task_status_changed:todo->in_progress');
        expect(keys).toContain('task:t1:task_status_changed:in_progress->done');
    });

    it('swallows a single recipient failure and continues', async () => {
        notifications.create
            .mockRejectedValueOnce(new Error('email down'))
            .mockResolvedValueOnce({});
        const sent = await svc.emit(
            'task_assigned',
            { taskId: 't', taskSlug: 'T-1', taskTitle: 'x' },
            ['u-a', 'u-b'],
        );
        expect(sent).toBe(1);
    });

    it('keeps the key of a notice about another record within its column', async () => {
        const about = (messageId: string) => ({
            taskId: '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c10',
            taskSlug: 'T-1',
            taskTitle: 'Hi',
            extra: { messageId },
        });
        await svc.emit('task_mentioned', about('7b1e0f7a-5d0c-4c5a-8f2e-3a9d6c4b2e11'), ['u']);
        await svc.emit('task_mentioned', about('c3f0b1d2-8e7a-4b6c-9d5e-1f2a3b4c5d60'), ['u']);
        const keys = notifications.create.mock.calls.map((c: any) => c[0]?.deduplicationKey);
        expect(new Set(keys).size).toBe(2);
        expect(Math.max(...keys.map((key: string) => key.length))).toBeLessThanOrEqual(100);
    });

    // EW-P2-3 — one due-soon notice per DEADLINE, not per day.
    it('keys task_due_soon by the due date, so a moved deadline is a new notice', async () => {
        const ctx = (dueAt: string) => ({
            taskId: 't1',
            taskSlug: 'T-1',
            taskTitle: 'Ship it',
            extra: { dueAt },
        });
        await svc.emit('task_due_soon', ctx('2026-10-16T20:00:00.000Z'), ['u']);
        await svc.emit('task_due_soon', ctx('2026-10-16T22:00:00.000Z'), ['u']);
        const keys = notifications.create.mock.calls.map((c: any) => c[0]?.deduplicationKey);
        expect(keys).toEqual([
            'task:t1:task_due_soon:due:2026-10-16T20:00:00.000Z',
            'task:t1:task_due_soon:due:2026-10-16T22:00:00.000Z',
        ]);
    });

    it('emitCounted reports how many recipients it tried', async () => {
        notifications.create.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({});
        const result = await svc.emitCounted(
            'task_due_soon',
            {
                taskId: 't',
                taskSlug: 'T-1',
                taskTitle: 'x',
                extra: { dueAt: '2026-10-16T20:00:00.000Z' },
            },
            ['u-a', 'u-b'],
        );
        expect(result).toEqual({ sent: 1, recipients: 2 });
        expect(svc.canDeliver()).toBe(true);
    });
});
