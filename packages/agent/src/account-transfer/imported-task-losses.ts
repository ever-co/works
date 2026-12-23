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

/** A Task of the file the import created, and the number it has in the account now. */
export interface ImportedTask {
    task: ExportedTask;
    importedSlug: string | undefined;
}

/** How many Tasks get a line of their own before the rest are counted in one line. */
export const TASK_LOSS_LINE_LIMIT = 20;

function losesOnlyItsStatus(task: ExportedTask, parts: string[]): boolean {
    return parts.length === 1 && !keepsDefaultStatus(task.status);
}

function ownLine(task: ExportedTask, importedSlug: string | undefined, parts: string[]): string {
    const leftBehind = listedInWords(parts);
    const keepsItsNumber = !importedSlug || importedSlug === task.slug;
    if (keepsItsNumber) {
        return `Task ${task.slug}: imported without ${leftBehind}`;
    }
    return `Task ${task.slug}: imported as ${importedSlug} without ${leftBehind}`;
}

function statusOnlyLine(count: number): string {
    if (count === 1) {
        return '1 Task starts in the backlog: an import does not carry its status';
    }
    return `${count} Tasks start in the backlog: an import does not carry their status`;
}

function notListedLine(count: number): string {
    if (count === 1) {
        return '1 more Task was imported without part of what it carried';
    }
    return `${count} more Tasks were imported without part of what they carried`;
}

/**
 * The lines an import result shows for Tasks it created without part of what the file
 * carried, short enough to read next to the Tasks it could not import: the Tasks that lost
 * only their status share one line, each other Task gets its own up to `limit`, and the
 * rest are counted.
 */
export function taskLossLines(imported: ImportedTask[], limit = TASK_LOSS_LINE_LIMIT): string[] {
    let statusOnly = 0;
    const own: string[] = [];
    for (const { task, importedSlug } of imported) {
        const parts = taskPartsLeftBehind(task);
        if (parts.length === 0) {
            continue;
        }
        if (losesOnlyItsStatus(task, parts)) {
            statusOnly += 1;
            continue;
        }
        own.push(ownLine(task, importedSlug, parts));
    }
    const lines: string[] = [];
    if (statusOnly > 0) {
        lines.push(statusOnlyLine(statusOnly));
    }
    lines.push(...own.slice(0, limit));
    const notListed = own.length - limit;
    if (notListed > 0) {
        lines.push(notListedLine(notListed));
    }
    return lines;
}
