import type { ActivityLog } from '../entities/activity-log.entity';
import { ActivityActionType } from '../entities/activity-log.types';

function isRecord(value: unknown): value is Record<string, unknown> {
    const isObject = typeof value === 'object' && value !== null;
    return isObject && !Array.isArray(value);
}

/**
 * Task rows whose writer stored the Task's title before every Task row kept it: the row of a
 * created Task (with its slug) and a rename (the title before and after).
 */
function writerStoredTitle(actionType: string, details: Record<string, unknown>): boolean {
    if (isRecord(details.title)) {
        return true;
    }
    const isCreatedRow = actionType === ActivityActionType.TASK_CREATED;
    const namesSlug = typeof details.slug === 'string';
    return isCreatedRow && namesSlug;
}

/** Knowledge rows keep the document's title for the app's own pages only. */
function isKnowledgeRow(actionType: string): boolean {
    return actionType.startsWith('kb_');
}

function titleKeptForTheApp(actionType: string, details: Record<string, unknown>): boolean {
    if (isKnowledgeRow(actionType)) {
        return true;
    }
    const isTaskRow = details.resourceType === 'task';
    if (!isTaskRow) {
        return false;
    }
    return !writerStoredTitle(actionType, details);
}

/**
 * The record as the analytics receive it. Task and knowledge rows keep a title for the app's own
 * pages, but an analytics event carries it only where the writer stored it itself, as before.
 * A record with nothing to leave out is returned as the same object.
 */
export function analyticsActivityOf(activity: ActivityLog): ActivityLog {
    const details = activity.details;
    if (!isRecord(details)) {
        return activity;
    }
    const hasTitle = Object.prototype.hasOwnProperty.call(details, 'title');
    if (!hasTitle) {
        return activity;
    }
    if (!titleKeptForTheApp(activity.actionType, details)) {
        return activity;
    }
    const withoutTitle = { ...details };
    delete withoutTitle.title;
    return { ...activity, details: withoutTitle };
}
