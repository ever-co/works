import { TaskStatus } from '../entities/task.entity';
import type { ExportedTask } from './agents-skills-tasks-types';

/** A part a Task can have several of, in the singular and the plural. */
interface Noun {
    one: string;
    many: string;
}

function regularNoun(one: string): Noun {
    return { one, many: `${one}s` };
}

/** `its assignee` for one, `its 3 assignees` for more. */
function countedPart(count: number, noun: Noun): string {
    if (count === 1) {
        return `its ${noun.one}`;
    }
    return `its ${count} ${noun.many}`;
}

function rowCount(value: unknown): number {
    if (!Array.isArray(value)) {
        return 0;
    }
    return value.length;
}

/** The older chat messages the export itself left out of the file, as the file says. */
function chatLeftOutByExport(task: ExportedTask): number {
    const leftOut = task.chatMessagesLeftOut;
    if (typeof leftOut !== 'number') {
        return 0;
    }
    if (!Number.isSafeInteger(leftOut) || leftOut < 0) {
        return 0;
    }
    return leftOut;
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

const EXTRA_REPOSITORY: Noun = { one: 'extra repository', many: 'extra repositories' };

/** What an import gave back of a Task, beyond what it creates for every Task. */
export interface RestoredParts {
    /** It kept its status. */
    status: boolean;
    /** How many of its chat messages it got back. */
    chatMessages: number;
    /** How many of its assignees it got back. */
    assignees: number;
    /** It is under its parent Task again. */
    parent: boolean;
    /** How many of its extra repositories it kept: only those the account has a connection for. */
    extraRepos: number;
}

export const NOTHING_RESTORED: RestoredParts = {
    status: false,
    chatMessages: 0,
    assignees: 0,
    parent: false,
    extraRepos: 0,
};

/** `its 3 chat messages` when none came back, `2 of its 3 chat messages` when some did. */
function partLeftOut(total: number, restored: number, noun: Noun): string {
    if (restored === 0) {
        return countedPart(total, noun);
    }
    return `${total - restored} of its ${total} ${noun.many}`;
}

function losesItsStatus(task: ExportedTask, restored: RestoredParts): boolean {
    if (restored.status) {
        return false;
    }
    return !keepsDefaultStatus(task.status);
}

/**
 * What a Task of the file carries that the import did not give back: its status when it
 * starts in the backlog, the chat messages, people and extra repositories it did not write,
 * the links it did not make, and its repeat schedule.
 */
export function taskPartsLeftBehind(
    task: ExportedTask,
    restored: RestoredParts = NOTHING_RESTORED,
): string[] {
    const parts: string[] = [];
    if (losesItsStatus(task, restored)) {
        parts.push(`its status "${task.status}"`);
    }
    const chatMessages = rowCount(task.chat) + chatLeftOutByExport(task);
    const counted: Array<[number, number, Noun]> = [
        [chatMessages, restored.chatMessages, regularNoun('chat message')],
        [rowCount(task.assignees), restored.assignees, regularNoun('assignee')],
        [rowCount(task.reviewers), 0, regularNoun('reviewer')],
        [rowCount(task.approvers), 0, regularNoun('approver')],
        [rowCount(task.extraRepos), restored.extraRepos, EXTRA_REPOSITORY],
    ];
    for (const [count, restoredCount, noun] of counted) {
        if (count > restoredCount) {
            parts.push(partLeftOut(count, restoredCount, noun));
        }
    }
    const links: Array<[unknown, boolean, string]> = [
        [task.workSourceId, false, 'its Work'],
        [task.missionSourceId, false, 'its Mission'],
        [task.ideaSourceId, false, 'its Idea'],
        [task.parentTaskSlug, restored.parent, 'its parent Task'],
    ];
    for (const [link, made, part] of links) {
        if (isLinked(link) && !made) {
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
    /** What the import gave back of it. Absent: nothing beyond what every Task gets. */
    restored?: RestoredParts;
}

/** How many Tasks get a line of their own before the rest are counted in one line. */
export const TASK_LOSS_LINE_LIMIT = 20;

function losesOnlyItsStatus(task: ExportedTask, restored: RestoredParts, parts: string[]): boolean {
    return parts.length === 1 && losesItsStatus(task, restored);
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
    for (const { task, importedSlug, restored = NOTHING_RESTORED } of imported) {
        const parts = taskPartsLeftBehind(task, restored);
        if (parts.length === 0) {
            continue;
        }
        if (losesOnlyItsStatus(task, restored, parts)) {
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
