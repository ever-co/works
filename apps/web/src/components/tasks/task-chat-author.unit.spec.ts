import { describe, expect, it } from 'vitest';
import type { TaskChatMessage } from '@/lib/api/tasks';
import { taskChatAuthorLabel } from './task-chat-author';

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

describe('taskChatAuthorLabel', () => {
    it('shows the name the answer carries for a person or an Agent', () => {
        expect(taskChatAuthorLabel(message({ authorName: 'Lena Hart' }), words)).toBe('Lena Hart');
        expect(
            taskChatAuthorLabel(message({ authorType: 'agent', authorName: 'Scout' }), words),
        ).toBe('Scout');
    });

    it('shows a neutral word for an author the account no longer has', () => {
        expect(taskChatAuthorLabel(message({ authorDeleted: true }), words)).toBe(
            'Deleted account',
        );
        expect(
            taskChatAuthorLabel(message({ authorType: 'agent', authorDeleted: true }), words),
        ).toBe('Deleted Agent');
    });

    it('keeps the start of the id when there is no name, as before', () => {
        expect(taskChatAuthorLabel(message({}), words)).toBe('3f2a91c0…');
    });

    it('keeps the integration name and the app for its own posts', () => {
        const integration = message({
            authorType: 'integration',
            externalAuthor: { name: 'Lena via the API', source: 'api' },
            authorName: 'Other',
        });
        expect(taskChatAuthorLabel(integration, words)).toBe('Lena via the API');
        expect(taskChatAuthorLabel(message({ authorType: 'system', authorId: null }), words)).toBe(
            'Ever Works',
        );
    });
});
