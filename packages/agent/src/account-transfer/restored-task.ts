import { TaskStatus } from '../entities/task.entity';
import type { TaskChatMessage } from '../entities/task-chat-message.entity';
import { assertTaskChatBody } from '../tasks-domain/task-chat-body';
import { looksLikeEmailAddress } from '../tasks-domain/task-chat-author-names';
import { withoutNulCharacters } from '../utils/sanitize.util';
import type { ExportedTask, ExportedTaskChatMessage } from './agents-skills-tasks-types';

/** The statuses an imported Task keeps. Any other one starts in the backlog. */
const KEPT_STATUSES: readonly TaskStatus[] = [TaskStatus.DONE, TaskStatus.CANCELLED];

/** The longest author name an imported comment starts with. */
export const RESTORED_AUTHOR_NAME_LIMIT = 80;

/** How many chat messages of one Task an import writes: the newest ones. */
export const RESTORED_CHAT_MESSAGES_PER_TASK = 500;

/**
 * The status a Task of the file keeps when it is imported: done or cancelled. Every other
 * status starts in the backlog, so an import never hands a Task to an Agent.
 */
export function restoredStatus(status: unknown): TaskStatus | undefined {
    return KEPT_STATUSES.find((kept) => kept === status);
}

/** A time of the file that can be kept: present, a time, and not later than `now`. */
function keptFileTime(value: unknown, now: Date): Date | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const time = Date.parse(value);
    if (Number.isNaN(time)) {
        return undefined;
    }
    if (time > now.getTime()) {
        return undefined;
    }
    return new Date(time);
}

/** A time of the file, or `now` when it is missing, not a time, or later than `now`. */
export function restoredTime(value: unknown, now: Date): Date {
    return keptFileTime(value, now) ?? now;
}

/**
 * The finish time of a Task the import keeps done or cancelled: the file's, when it can be
 * kept. Without one, a done Task finishes at the import, and a cancelled Task has none, as the
 * app gives a finish time only to a done Task.
 */
export function restoredFinishTime(
    keptStatus: TaskStatus | undefined,
    completedAt: unknown,
    now: Date,
): Date | undefined {
    if (!keptStatus) {
        return undefined;
    }
    const fromFile = keptFileTime(completedAt, now);
    if (fromFile) {
        return fromFile;
    }
    if (keptStatus === TaskStatus.DONE) {
        return now;
    }
    return undefined;
}

function oldNumber(slug: unknown): number | undefined {
    if (typeof slug !== 'string') {
        return undefined;
    }
    const match = /-(\d+)$/.exec(slug);
    if (!match) {
        return undefined;
    }
    return Number(match[1]);
}

interface NumberedTask {
    task: ExportedTask;
    index: number;
    number: number | undefined;
}

function compareWithoutBothNumbers(a: NumberedTask, b: NumberedTask): number {
    if (a.number !== undefined) {
        return -1;
    }
    if (b.number !== undefined) {
        return 1;
    }
    return a.index - b.index;
}

function compareOldNumbers(a: NumberedTask, b: NumberedTask): number {
    if (a.number === undefined || b.number === undefined) {
        return compareWithoutBothNumbers(a, b);
    }
    const byNumber = a.number - b.number;
    if (byNumber !== 0) {
        return byNumber;
    }
    return a.index - b.index;
}

/**
 * The Tasks of the file in the order of their old numbers, so their new numbers follow the
 * same order. A Task without a number keeps its place after the numbered ones.
 */
export function inOldNumberOrder(tasks: readonly ExportedTask[]): ExportedTask[] {
    const numbered = tasks.map((task, index) => ({ task, index, number: oldNumber(task.slug) }));
    return numbered.sort(compareOldNumbers).map((entry) => entry.task);
}

function authorPrefix(authorName: unknown): string {
    if (typeof authorName !== 'string') {
        return '';
    }
    const name = withoutNulCharacters(authorName).replace(/\s+/g, ' ').trim();
    if (name.length === 0) {
        return '';
    }
    if (looksLikeEmailAddress(name)) {
        return '';
    }
    const shortened = [...name].slice(0, RESTORED_AUTHOR_NAME_LIMIT).join('');
    return `${shortened}: `;
}

function passesCommentChecks(body: string): boolean {
    try {
        assertTaskChatBody(body);
        return true;
    } catch {
        return false;
    }
}

/**
 * The text an imported comment is written with: its author's name in front ("lena.hart:
 * ..."), when the file names one, without the NUL character. It passes the same checks as
 * a comment written in the app: `undefined` when it fails them, so it stays out, and the
 * name is left out when it alone makes the comment fail them.
 */
export function restoredCommentBody(message: ExportedTaskChatMessage): string | undefined {
    if (typeof message.body !== 'string') {
        return undefined;
    }
    const body = withoutNulCharacters(message.body);
    if (!passesCommentChecks(body)) {
        return undefined;
    }
    const prefix = authorPrefix(message.authorName);
    if (prefix.length === 0) {
        return body;
    }
    const named = `${prefix}${body}`;
    if (passesCommentChecks(named)) {
        return named;
    }
    return body;
}

/** An entry of a file's chat that can be read as a message: a file edited by hand may hold anything. */
function isChatEntry(value: unknown): value is ExportedTaskChatMessage {
    return typeof value === 'object' && value !== null;
}

/** A line the app wrote itself. The export writes every stored author type. */
function isSystemLine(message: ExportedTaskChatMessage): boolean {
    const authorType: string = message.authorType;
    return authorType === 'system';
}

/**
 * The chat rows an import writes for a Task: its newest
 * {@link RESTORED_CHAT_MESSAGES_PER_TASK} messages that pass the comment checks, in their
 * order, each at its own time. A person's or an Agent's message is written as the importing
 * person, with the author's name in front; a line the app wrote stays a line of the app.
 */
export function restoredChatRows(
    taskId: string,
    userId: string,
    chat: unknown,
    now: Date,
): Partial<TaskChatMessage>[] {
    if (!Array.isArray(chat)) {
        return [];
    }
    const rows: Partial<TaskChatMessage>[] = [];
    const newest: unknown[] = chat.slice(-RESTORED_CHAT_MESSAGES_PER_TASK);
    for (const message of newest) {
        if (!isChatEntry(message)) {
            continue;
        }
        const body = restoredCommentBody(message);
        if (body === undefined) {
            continue;
        }
        const createdAt = restoredTime(message.createdAt, now);
        if (isSystemLine(message)) {
            rows.push({ taskId, authorType: 'system', authorId: null, body, createdAt });
            continue;
        }
        rows.push({ taskId, authorType: 'user', authorId: userId, body, createdAt });
    }
    return rows;
}
