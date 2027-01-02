import type { NotificationTextValue } from '@ever-works/contracts';
import { NOTIFICATION_TEXTS } from '../../notifications/notification-texts';
import { taskNoticeText } from '../task-notice-text';
import {
    TaskNotificationService,
    type TaskNotificationEvent,
    type TaskNotificationContext,
} from '../task-notification.service';

const CONTEXT: TaskNotificationContext = {
    taskId: 't-1',
    taskSlug: 'T-7',
    taskTitle: 'Fix login',
    actorAgentSlug: 'nova',
    fromStatus: 'in_progress',
    toStatus: 'in_review',
    extra: { days: 4 },
};

async function stored(event: TaskNotificationEvent, context = CONTEXT) {
    const create = jest.fn().mockResolvedValue({ id: 'n' });
    const watchers = { findByTaskId: jest.fn().mockResolvedValue([]) };
    const service = new TaskNotificationService(watchers as never, { create } as never);
    await service.emit(event, context, ['u-1']);
    return create.mock.calls[0][0];
}

function written(sentence: string, values: Record<string, NotificationTextValue>): string {
    return sentence.replace(/\{(\w+)\}/g, (_placeholder, name: string) => {
        const value = values[name];
        if (typeof value === 'string') return value;
        return String(Object.values(value)[0]);
    });
}

describe('the sentences of the Task notifications', () => {
    it.each<TaskNotificationEvent>([
        'task_assigned',
        'task_mentioned',
        'task_approval_requested',
        'task_blocked',
        'task_due_soon',
        'task_recurrence_fired',
        'task_run_no_agent',
        'task_stalled',
    ])('say the same as the stored English of %s', async (event) => {
        const { title, message, actionLabel, metadata } = await stored(event);
        const { text } = metadata;
        const { titles, messages, actions } = NOTIFICATION_TEXTS;

        expect(written(titles[text.title as keyof typeof titles], text.values)).toBe(title);
        expect(written(messages[text.message as keyof typeof messages], text.values)).toBe(message);
        expect(actions[text.action as keyof typeof actions]).toBe(actionLabel);
    });

    it('name the statuses of a move, so that they can be translated', async () => {
        const { title, metadata } = await stored('task_status_changed');

        expect(title).toBe('T-7 → in_review');
        expect(metadata.text).toMatchObject({
            title: 'taskMoved',
            message: 'taskMoved',
            values: {
                from: { phrase: 'statusInProgress' },
                to: { phrase: 'statusInReview' },
                status: { phrase: 'statusInReview' },
            },
        });
    });

    it('are left out where the stored English says something else', () => {
        const stored = {
            title: 'T-7 waits for your approval',
            message: 'It waits for your review.',
        };

        const text = taskNoticeText('task_approval_requested', CONTEXT, 'Nova', stored);

        expect(text).toMatchObject({ title: 'taskApproval', message: undefined });
    });

    it('are none for an event they do not know', () => {
        const event = 'task_from_the_future' as TaskNotificationEvent;

        expect(taskNoticeText(event, CONTEXT, 'Nova', { title: '', message: '' })).toBeUndefined();
    });

    it('keep a status they do not know, and call nobody by a phrase', async () => {
        const context = { ...CONTEXT, actorAgentSlug: undefined, toStatus: 'archived' };

        const { message, metadata } = await stored('task_status_changed', context);

        expect(message).toBe('Someone moved "Fix login" from in_progress to archived.');
        expect(metadata.text.values).toMatchObject({
            actor: { phrase: 'someone' },
            to: 'archived',
        });
    });
});
