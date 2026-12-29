import type { NotificationText, NotificationTextValue } from '@ever-works/contracts';
import {
    phrase,
    writeNotification,
    type NotificationPhrase,
    type NotificationSentences,
} from '../notifications/notification-texts';
import type { TaskNotificationContext, TaskNotificationEvent } from './task-notification.service';

/** The title and the message of an event carry the same key. */
type TaskSentence = NotificationSentences['title'] & NonNullable<NotificationSentences['message']>;

/** An event without a sentence here stays in English. */
const SENTENCES: Readonly<Partial<Record<TaskNotificationEvent, TaskSentence>>> = {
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

function rawStatus(status: string | undefined): NotificationTextValue {
    return status ?? '?';
}

function valuesOf(
    context: TaskNotificationContext,
    actor: NotificationTextValue,
    writeStatus: (status: string | undefined) => NotificationTextValue,
): NonNullable<NotificationText['values']> {
    return {
        slug: context.taskSlug,
        task: context.taskTitle,
        actor,
        from: writeStatus(context.fromStatus),
        to: writeStatus(context.toStatus),
        status: writeStatus(context.toStatus),
        days: { number: Number(context.extra?.days ?? 0) },
    };
}

function keyWhenSame(
    sentence: TaskSentence,
    english: string,
    stored: string,
): TaskSentence | undefined {
    if (english === stored) {
        return sentence;
    }
    return undefined;
}

/**
 * Names a sentence only when it says what is stored in English, so that a case with words of its
 * own is shown in English instead of with the wrong sentence. `actor` is null for somebody
 * without a name to show.
 */
export function taskNoticeText(
    event: TaskNotificationEvent,
    context: TaskNotificationContext,
    actor: string | null,
    stored: { title: string; message: string },
): NotificationText | undefined {
    const sentence = SENTENCES[event];
    if (!sentence) {
        return undefined;
    }
    const shownActor = actor ?? phrase('someone');
    const english = writeNotification({
        title: sentence,
        message: sentence,
        action: 'openTask',
        values: valuesOf(context, shownActor, rawStatus),
    });
    return {
        title: keyWhenSame(sentence, english.title, stored.title),
        message: keyWhenSame(sentence, english.message, stored.message),
        action: 'openTask',
        values: valuesOf(context, shownActor, statusValue),
    };
}
