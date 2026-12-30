import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TaskChatMessage } from '@/lib/api/tasks';
import { TaskChatAuthorName } from './TaskChatAuthorName';

const words = {
    system: 'Ever Works',
    deletedPerson: 'Deleted account',
    deletedAgent: 'Deleted Agent',
};

function message(overrides: Partial<TaskChatMessage>): TaskChatMessage {
    return {
        id: 'm-1',
        taskId: 't-1',
        authorType: 'user',
        authorId: '3f2a91c0-5b7d-4e2a-9c1f-1a2b3c4d5e6f',
        body: 'Booked the room.',
        mentions: null,
        attachments: null,
        editedAt: null,
        createdAt: '2026-12-01T09:00:00.000Z',
        updatedAt: '2026-12-01T09:00:00.000Z',
        ...overrides,
    };
}

describe('TaskChatAuthorName', () => {
    it("writes an author's name in the text font", () => {
        render(<TaskChatAuthorName message={message({ authorName: 'Inès Ford' })} words={words} />);

        expect(screen.getByText('Inès Ford')).not.toHaveClass('font-mono');
    });

    it('writes the word for a deleted author in the text font', () => {
        render(<TaskChatAuthorName message={message({ authorDeleted: true })} words={words} />);

        expect(screen.getByText('Deleted account')).not.toHaveClass('font-mono');
    });

    it('writes the start of an id in the code font when no name is known', () => {
        render(<TaskChatAuthorName message={message({})} words={words} />);

        expect(screen.getByText('3f2a91c0…')).toHaveClass('font-mono');
    });
});
