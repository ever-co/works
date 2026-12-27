import { TaskNotificationService } from '../task-notification.service';
import { TaskRecurrenceDispatcherService } from '../task-recurrence-dispatcher.service';

/**
 * Task board stall notice: one per standstill, to the owner and the user assignees. There is no
 * stored "already told" mark, so the notice key carries the rule and is what these tests pin.
 */
describe('TaskRecurrenceDispatcherService.notifyStalled', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const stoppedAt = new Date('2026-12-17T09:00:00Z');
    const task = {
        id: 't1',
        slug: 'T-42',
        title: 'Publish the pricing page',
        userId: 'owner',
        updatedAt: stoppedAt,
    };

    function build(stalled = [task]) {
        const tasks = { findStalledTasks: jest.fn().mockResolvedValue(stalled) };
        const store = { create: jest.fn().mockResolvedValue({}) };
        const watchers = { findByTaskId: jest.fn().mockResolvedValue([]) };
        const notifications = new TaskNotificationService(watchers as never, store as never);
        const assignees = {
            findByTaskId: jest.fn().mockResolvedValue([
                { assigneeType: 'user', assigneeId: 'marie' },
                { assigneeType: 'agent', assigneeId: 'agent-1' },
            ]),
        };
        const service = new TaskRecurrenceDispatcherService(
            tasks as never,
            {} as never,
            notifications,
            assignees as never,
        );
        return { service, tasks, store };
    }

    const keysOf = (store: { create: jest.Mock }) =>
        store.create.mock.calls.map(([notice]) => notice.deduplicationKey);

    it('reads fresh standstills only and tells the owner and the user assignees', async () => {
        const { service, tasks, store } = build();

        const summary = await service.notifyStalled(50, now);

        expect(tasks.findStalledTasks).toHaveBeenCalledWith(
            50,
            new Date('2026-12-11T12:00:00Z'),
            new Date('2026-12-18T12:00:00Z'),
        );
        expect(store.create.mock.calls.map(([notice]) => notice.userId)).toEqual([
            'owner',
            'marie',
        ]);
        expect(store.create.mock.calls[0][0].title).toBe('T-42 has not moved in 3 days');
        expect(summary).toEqual({ limit: 50, stalledCount: 1, notified: 1, failed: 0 });
    });

    it('keeps one key for a standstill and takes a new one once the Task moved', async () => {
        const first = build();
        await first.service.notifyStalled(50, now);
        const later = build();
        await later.service.notifyStalled(50, new Date('2026-12-20T18:00:00Z'));
        const movedAgain = build([{ ...task, updatedAt: new Date('2026-12-18T08:00:00Z') }]);
        await movedAgain.service.notifyStalled(50, new Date('2026-12-21T12:00:00Z'));

        expect(keysOf(later.store)).toEqual(keysOf(first.store));
        expect(keysOf(movedAgain.store)[0]).not.toBe(keysOf(first.store)[0]);
    });

    it('counts a failed notice and goes on with the next Task', async () => {
        const { service, store } = build([task, { ...task, id: 't2', slug: 'T-43' }]);
        store.create.mockRejectedValueOnce(new Error('down'));

        await expect(service.notifyStalled(50, now)).resolves.toMatchObject({
            notified: 1,
            failed: 1,
        });
    });
});
