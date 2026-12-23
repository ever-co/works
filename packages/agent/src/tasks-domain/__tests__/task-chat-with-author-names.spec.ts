import { TaskChatService } from '../task-chat.service';
import type { TaskChatMessage } from '../../entities/task-chat-message.entity';

function message(id: string, authorType: string, authorId: string | null): TaskChatMessage {
    return { id, taskId: 't-1', authorType, authorId, body: `Message ${id}` } as TaskChatMessage;
}

function makeService(withReaders: boolean) {
    const users = {
        findById: jest.fn(async (id: string) => {
            if (id === 'u-lena') return { displayName: 'Lena Hart', username: 'lena.hart' };
            if (id === 'u-mail') return { displayName: null, username: 'sam@example.com' };
            return null;
        }),
    };
    const agents = {
        findById: jest.fn(async (id: string) => {
            if (id === 'a-scout') return { name: 'Scout' };
            return null;
        }),
    };
    const service = new TaskChatService(
        {} as any,
        {} as any,
        {} as any,
        undefined, // activityLog
        undefined, // runs
        undefined, // chatDispatcher
        undefined, // steering
        undefined, // dispatchGate
        undefined, // domainEvents
        undefined, // accessPolicy
        undefined, // missionRows
        undefined, // questionAnswers
        withReaders ? (users as any) : undefined,
        withReaders ? (agents as any) : undefined,
    );
    return { service, users, agents };
}

describe('TaskChatService.withAuthorNames', () => {
    it('adds the name a reader sees beside each message, and marks an author who is gone', async () => {
        const { service, users } = makeService(true);
        const messages = [
            message('m-1', 'user', 'u-lena'),
            message('m-2', 'agent', 'a-scout'),
            message('m-3', 'user', 'u-lena'),
            message('m-4', 'user', 'u-gone'),
            message('m-5', 'agent', 'a-gone'),
            message('m-6', 'user', 'u-mail'),
            message('m-7', 'system', null),
        ];

        const named = await service.withAuthorNames(messages);

        expect(named.map((m) => [m.id, m.authorName, m.authorDeleted])).toEqual([
            ['m-1', 'Lena Hart', undefined],
            ['m-2', 'Scout', undefined],
            ['m-3', 'Lena Hart', undefined],
            ['m-4', undefined, true],
            ['m-5', undefined, true],
            ['m-6', undefined, undefined],
            ['m-7', undefined, undefined],
        ]);
        expect(named[0]).toMatchObject({ authorId: 'u-lena', body: 'Message m-1' });
        expect(users.findById).toHaveBeenCalledTimes(3);
    });

    it('gives the messages back as they are without the readers', async () => {
        const { service } = makeService(false);
        const messages = [message('m-1', 'user', 'u-lena'), message('m-2', 'agent', 'a-gone')];

        expect(await service.withAuthorNames(messages)).toEqual(messages);
    });
});
