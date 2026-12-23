import { TaskStatus } from '../entities/task.entity';
import type { ExportedTask } from './agents-skills-tasks-types';

/** `its assignee` for one, `its 3 assignees` for more. */
function countedPart(count: number, noun: string): string {
    if (count === 1) {
        return `its ${noun}`;
    }
    return `its ${count} ${noun}s`;
}

function rowCount(value: unknown): number {
    if (!Array.isArray(value)) {
        return 0;
    }
    return value.length;
}

function isLinked(value: unknown): boolean {
    return typeof value === 'string' && value.length > 0;
}

function keepsDefaultStatus(status: unknown): boolean {
    if (typeof status !== 'string') {
        return true;
    }
    return status === TaskStatus.BACKLOG;
}

/**
 * What a Task of the file carries that the import does not create: it starts in the
 * backlog, without its chat, its people, its links or its repeat schedule.
 */
export function taskPartsLeftBehind(task: ExportedTask): string[] {
    const parts: string[] = [];
    if (!keepsDefaultStatus(task.status)) {
        parts.push(`its status "${task.status}"`);
    }
    const counted: Array<[unknown, string]> = [
        [task.chat, 'chat message'],
        [task.assignees, 'assignee'],
        [task.reviewers, 'reviewer'],
        [task.approvers, 'approver'],
    ];
    for (const [rows, noun] of counted) {
        const count = rowCount(rows);
        if (count > 0) {
            parts.push(countedPart(count, noun));
        }
    }
    const links: Array<[unknown, string]> = [
        [task.workSourceId, 'its Work'],
        [task.missionSourceId, 'its Mission'],
        [task.ideaSourceId, 'its Idea'],
        [task.parentTaskSlug, 'its parent Task'],
    ];
    for (const [link, part] of links) {
        if (isLinked(link)) {
            parts.push(part);
        }
    }
    if (task.isRecurring === true) {
        parts.push('its repeat schedule');
    }
    return parts;
}

function listedInWords(parts: string[]): string {
    if (parts.length === 1) {
        return parts[0];
    }
    const last = parts[parts.length - 1];
    return `${parts.slice(0, -1).join(', ')} and ${last}`;
}

/**
 * The line an import adds for a Task it created without some of what the file carried,
 * naming the number the Task has now; `undefined` when the Task arrived whole.
 */
export function importedTaskWarning(
    task: ExportedTask,
    importedSlug: string | undefined,
): string | undefined {
    const parts = taskPartsLeftBehind(task);
    if (parts.length === 0) {
        return undefined;
    }
    const leftBehind = listedInWords(parts);
    const keepsItsNumber = !importedSlug || importedSlug === task.slug;
    if (keepsItsNumber) {
        return `${task.slug}: imported without ${leftBehind}`;
    }
    return `${task.slug}: imported as ${importedSlug} without ${leftBehind}`;
}
