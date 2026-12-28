import type { NotificationText, NotificationTextValue } from '@ever-works/contracts';
import {
    phrase,
    type NotificationPhrase,
    type NotificationSentences,
} from '../notifications/notification-texts';
import type { TaskNotificationContext, TaskNotificationEvent } from './task-notification.service';

/** The title and the message of an event carry the same key. */
type TaskSentence = NotificationSentences['title'] & NonNullable<NotificationSentences['message']>;

const SENTENCES: Readonly<Record<TaskNotificationEvent, TaskSentence>> = {
    task_assigned: 'taskAssigned',
    task_mentioned: 'taskMentioned',
    task_status_changed: 'taskMoved',
    task_approval_requested: 'taskApproval',
    task_blocked: 'taskBlocked',
    task_due_soon: 'taskDueSoon',
    task_recurrence_fired: 'taskRecurrence',
    task_run_no_agent: 'taskNeedsAgent',
    task_stalled: 'taskStalled',
};

const STATUSES: Readonly<Record<string, NotificationPhrase>> = {
    backlog: 'statusBacklog',
    todo: 'statusTodo',
    in_progress: 'statusInProgress',
    in_review: 'statusInReview',
    blocked: 'statusBlocked',
    done: 'statusDone',
    cancelled: 'statusCancelled',
};

function statusValue(status: string | undefined): NotificationTextValue {
    const known = STATUSES[status ?? ''];
    if (known) {
        return phrase(known);
    }
    return status ?? '?';
}

/** `actor` is null for somebody without a name to show. */
export function taskNoticeText(
    event: TaskNotificationEvent,
    context: TaskNotificationContext,
    actor: string | null,
): NotificationText {
    const sentence = SENTENCES[event];
    return {
        title: sentence,
        message: sentence,
        action: 'openTask',
        values: {
            slug: context.taskSlug,
            task: context.taskTitle,
            actor: actor ?? phrase('someone'),
            from: statusValue(context.fromStatus),
            to: statusValue(context.toStatus),
            status: statusValue(context.toStatus),
            days: { number: Number(context.extra?.days ?? 0) },
        },
    };
}
