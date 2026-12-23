import { TaskStatus } from '../entities/task.entity';
import type { ExportedTask, ExportedTaskChatMessage } from './agents-skills-tasks-types';
import {
    RESTORED_AUTHOR_NAME_LIMIT,
    RESTORED_CHAT_MESSAGES_PER_TASK,
    inOldNumberOrder,
    restoredChatRows,
    restoredCommentBody,
    restoredFinishTime,
    restoredStatus,
    restoredTime,
} from './restored-task';

const NOW = new Date('2026-12-23T16:00:00.000Z');

function taskNumbered(slug: string): ExportedTask {
    return { slug } as ExportedTask;
}

function comment(body: unknown, authorName?: unknown): ExportedTaskChatMessage {
    return {
        authorType: 'user',
        authorIdentifier: 'u-old',
        authorName,
        body,
        createdAt: '2026-11-02T10:00:00.000Z',
    } as ExportedTaskChatMessage;
}

describe('restoredStatus', () => {
    it('keeps done and cancelled', () => {
        expect(restoredStatus('done')).toBe(TaskStatus.DONE);
        expect(restoredStatus('cancelled')).toBe(TaskStatus.CANCELLED);
    });

    it('keeps no open status, so the Task starts in the backlog', () => {
        for (const status of [
            'backlog',
            'todo',
            'in_progress',
            'in_review',
            'blocked',
            'finished',
            42,
        ]) {
            expect(restoredStatus(status)).toBeUndefined();
        }
    });
});

describe('restoredFinishTime', () => {
    it("keeps the file's time of a done or cancelled Task", () => {
        for (const status of [TaskStatus.DONE, TaskStatus.CANCELLED]) {
            expect(restoredFinishTime(status, '2025-06-30T08:15:00.000Z', NOW)?.toISOString()).toBe(
                '2025-06-30T08:15:00.000Z',
            );
        }
    });

    it('finishes a done Task at the import without a valid time, and leaves a cancelled one without', () => {
        for (const completedAt of [null, undefined, 'soon', '2999-01-01T00:00:00.000Z']) {
            expect(restoredFinishTime(TaskStatus.DONE, completedAt, NOW)).toBe(NOW);
            expect(restoredFinishTime(TaskStatus.CANCELLED, completedAt, NOW)).toBeUndefined();
        }
    });

    it('gives no finish time to a Task that does not keep its status', () => {
        expect(restoredFinishTime(undefined, '2025-06-30T08:15:00.000Z', NOW)).toBeUndefined();
    });
});

describe('restoredTime', () => {
    it('keeps a past time of the file', () => {
        expect(restoredTime('2025-06-30T08:15:00.000Z', NOW).toISOString()).toBe(
            '2025-06-30T08:15:00.000Z',
        );
    });

    it('takes the time of the import for a missing, invalid or future time', () => {
        for (const value of [
            undefined,
            null,
            '',
            'yesterday',
            1719735300000,
            '2027-01-05T00:00:00.000Z',
        ]) {
            expect(restoredTime(value, NOW)).toBe(NOW);
        }
    });
});

describe('inOldNumberOrder', () => {
    it('orders the Tasks by their old numbers, a Task without one last in its place', () => {
        const ordered = inOldNumberOrder([
            taskNumbered('T-12'),
            taskNumbered('draft'),
            taskNumbered('T-3'),
            taskNumbered('T-100'),
            taskNumbered('notes'),
        ]);

        expect(ordered.map((task) => task.slug)).toEqual([
            'T-3',
            'T-12',
            'T-100',
            'draft',
            'notes',
        ]);
    });
});

describe('restoredCommentBody', () => {
    it('puts the author name in front', () => {
        expect(restoredCommentBody(comment('The benches arrive on Friday.', 'lena.hart'))).toBe(
            'lena.hart: The benches arrive on Friday.',
        );
    });

    it('writes a comment without a name as it is', () => {
        expect(restoredCommentBody(comment('The benches arrive on Friday.'))).toBe(
            'The benches arrive on Friday.',
        );
    });

    it('leaves out a name that is an e-mail address or only spaces', () => {
        expect(restoredCommentBody(comment('Done.', 'lena@example.com'))).toBe('Done.');
        expect(restoredCommentBody(comment('Done.', '   '))).toBe('Done.');
    });

    it('shortens a long name and drops the NUL character from the name and the text', () => {
        const body = restoredCommentBody(comment('Ready\u0000.', `${'a'.repeat(200)}\u0000`));

        expect(body).toBe(`${'a'.repeat(RESTORED_AUTHOR_NAME_LIMIT)}: Ready.`);
    });

    it('writes a comment without its name when the name would make it too long', () => {
        const longest = 'x'.repeat(16 * 1024);

        expect(restoredCommentBody(comment(longest, 'lena.hart'))).toBe(longest);
    });

    it('leaves out a comment that fails the checks on its own', () => {
        expect(restoredCommentBody(comment('   ', 'lena.hart'))).toBeUndefined();
        expect(restoredCommentBody(comment('x'.repeat(16 * 1024 + 1)))).toBeUndefined();
        expect(restoredCommentBody(comment(undefined, 'lena.hart'))).toBeUndefined();
    });
});

describe('restoredChatRows', () => {
    it('writes a person or Agent message as the importer, with the name in front and its own time', () => {
        const rows = restoredChatRows(
            't-new',
            'u-importer',
            [
                comment('The benches arrive on Friday.', 'lena.hart'),
                { ...comment('Booked the van.', 'Scout'), authorType: 'agent' },
            ],
            NOW,
        );

        expect(rows).toEqual([
            {
                taskId: 't-new',
                authorType: 'user',
                authorId: 'u-importer',
                body: 'lena.hart: The benches arrive on Friday.',
                createdAt: new Date('2026-11-02T10:00:00.000Z'),
            },
            {
                taskId: 't-new',
                authorType: 'user',
                authorId: 'u-importer',
                body: 'Scout: Booked the van.',
                createdAt: new Date('2026-11-02T10:00:00.000Z'),
            },
        ]);
    });

    it('keeps a line of the app a line of the app', () => {
        const line = {
            ...comment('Run finished.'),
            authorType: 'system',
        } as unknown as ExportedTaskChatMessage;

        const rows = restoredChatRows('t-new', 'u-importer', [line], NOW);

        expect(rows[0]).toMatchObject({
            authorType: 'system',
            authorId: null,
            body: 'Run finished.',
        });
    });

    it('takes the newest messages up to the limit and leaves out one that fails the checks', () => {
        const chat = Array.from({ length: RESTORED_CHAT_MESSAGES_PER_TASK + 2 }, (_, index) =>
            comment(`Note ${index + 1}`),
        );
        chat[RESTORED_CHAT_MESSAGES_PER_TASK + 1] = comment('   ');

        const rows = restoredChatRows('t-new', 'u-importer', chat, NOW);

        expect(rows).toHaveLength(RESTORED_CHAT_MESSAGES_PER_TASK - 1);
        expect(rows[0].body).toBe('Note 3');
        expect(rows[rows.length - 1].body).toBe(`Note ${RESTORED_CHAT_MESSAGES_PER_TASK + 1}`);
    });

    it('passes over an entry that is not a message', () => {
        const chat = [null, 'Thanks!', 7, comment('Booked the van.')];

        const rows = restoredChatRows('t-new', 'u-importer', chat, NOW);

        expect(rows.map((row) => row.body)).toEqual(['Booked the van.']);
    });

    it('writes nothing for a chat that is not a list', () => {
        expect(restoredChatRows('t-new', 'u-importer', 'none', NOW)).toEqual([]);
    });
});
