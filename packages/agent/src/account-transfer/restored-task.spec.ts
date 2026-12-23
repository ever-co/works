import { TaskStatus } from '../entities/task.entity';
import type { ExportedTask, ExportedTaskChatMessage } from './agents-skills-tasks-types';
import {
    RESTORED_AUTHOR_NAME_LIMIT,
    inOldNumberOrder,
    restoredCommentBody,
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
