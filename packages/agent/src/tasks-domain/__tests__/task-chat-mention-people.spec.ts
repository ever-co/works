import type { Task } from '../../entities/task.entity';
import type { TaskChatMessage } from '../../entities/task-chat-message.entity';
import type { RecordAccessContext } from '../../record-visibility/record-access.types';
import type { RecordAccessPolicy } from '../../record-visibility/record-access-policy.service';
import type { TaskRepository } from '../../database/repositories/task.repository';
import type { UserRepository } from '../../database/repositories/user.repository';
import { TaskChatService, type MentionLookups } from '../task-chat.service';
import {
    TaskMentionPeopleService,
    mentionedNames,
    type MentionableAgent,
} from '../task-mention-people.service';

const MARIE = 'u-marie';
const PAUL = 'u-paul';
const SCOPE = { tenantId: 'tenant-1', organizationId: 'org-1' };
const TASK = {
    id: 't1',
    userId: MARIE,
    slug: 'T-1',
    title: 'Update the price page',
    ...SCOPE,
} as Task;

const COLLEAGUE = { tenantId: SCOPE.tenantId, isActive: true };
const PEOPLE = [
    { ...COLLEAGUE, id: MARIE, slug: 'marie', username: 'marie' },
    { ...COLLEAGUE, id: PAUL, slug: 'paul', username: 'paul', displayName: 'Paul Martin' },
    { ...COLLEAGUE, id: 'u-olga', slug: 'olga', username: 'olga' },
    { ...COLLEAGUE, id: 'u-left', slug: 'left', username: 'left', isActive: false },
    { ...COLLEAGUE, id: 'u-guest', slug: 'guest', username: 'guest', tenantId: 'tenant-2' },
];
/** Olga has an account and may not read this Task. */
const READERS = [MARIE, PAUL, 'u-left', 'u-guest'];

function mentionPeople(task: Task = TASK): TaskMentionPeopleService {
    const tasks = {
        findVisibleById: jest.fn(async (_id: string, context: RecordAccessContext) => {
            const { principal } = context;
            const isReader = principal.kind === 'user' && READERS.includes(principal.userId);
            return isReader ? task : null;
        }),
    };
    const users = {
        findBySlug: jest.fn(
            async (slug: string) => PEOPLE.find((person) => person.slug === slug) ?? null,
        ),
    };
    const policy = {
        findTaskReaders: jest.fn(async () => [PEOPLE[1], PEOPLE[3]]),
        contextFor: jest.fn(async (principal: RecordAccessContext['principal']) => ({ principal })),
    };
    return new TaskMentionPeopleService(
        tasks as unknown as TaskRepository,
        users as unknown as UserRepository,
        policy as unknown as RecordAccessPolicy,
    );
}

function buildChat(people = mentionPeople()) {
    const stored = new Map<string, Partial<TaskChatMessage>>();
    const messages = {
        create: jest.fn(async (data: Partial<TaskChatMessage>) => {
            const row = { ...data, id: `m${stored.size + 1}`, createdAt: new Date() };
            stored.set(row.id, row);
            return row;
        }),
        findById: jest.fn(async (id: string) => stored.get(id) ?? null),
        updateBodyAndMentions: jest.fn(
            async (id: string, body: string, mentions: TaskChatMessage['mentions']) => {
                stored.set(id, { ...stored.get(id), body, mentions });
            },
        ),
    };
    const notifications = { emit: jest.fn().mockResolvedValue(1) };
    const none = undefined;
    const dependencies = [
        { findByIdAndUser: jest.fn().mockResolvedValue(TASK) },
        messages,
        { add: jest.fn() },
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        people,
        notifications,
    ] as unknown as ConstructorParameters<typeof TaskChatService>;
    const chat = new TaskChatService(...dependencies);
    const post = (body: string, lookups: MentionLookups = { mentionPeople: true }, by = MARIE) =>
        chat.post(by, { taskId: 't1', authorType: 'user', authorId: by, body }, lookups, SCOPE);
    return { chat, post, notifications };
}

describe('mentioning a person in a Task chat', () => {
    it('keeps the mention and tells the person, once for a message that names them twice', async () => {
        const { post, notifications } = buildChat();

        const message = await post('@paul can you check the table? Thanks @paul');

        expect(message.mentions).toEqual([{ type: 'user', id: PAUL, slug: 'paul' }]);
        expect(notifications.emit).toHaveBeenCalledTimes(1);
        expect(notifications.emit).toHaveBeenCalledWith(
            'task_mentioned',
            {
                taskId: 't1',
                taskSlug: 'T-1',
                taskTitle: 'Update the price page',
                actorUserId: MARIE,
                extra: { messageId: message.id },
            },
            [PAUL],
        );
    });

    it('never tells the author', async () => {
        const { post, notifications } = buildChat();

        const message = await post('Note for me, @marie');

        expect(message.mentions).toEqual([{ type: 'user', id: MARIE, slug: 'marie' }]);
        expect(notifications.emit).not.toHaveBeenCalled();
    });

    it.each([
        ['somebody who cannot read the Task', 'What does @olga think?'],
        ['a closed account', 'What does @left think?'],
        ['a Work member of another Tenant', 'What does @guest think?'],
        ['a name nobody has', 'What does @nobody think?'],
        ['an e-mail address', 'Write to sales@paul.example'],
    ])('leaves %s as plain text and tells nobody', async (_who, body) => {
        const { post, notifications } = buildChat();

        const message = await post(body);

        expect(message.mentions).toBeNull();
        expect(message.body).toBe(body);
        expect(notifications.emit).not.toHaveBeenCalled();
    });

    it('mentions nobody for a caller that may not, such as an integration or a run', async () => {
        const { post, notifications } = buildChat();

        const message = await post('@paul look', {});

        expect(message.mentions).toBeNull();
        expect(notifications.emit).not.toHaveBeenCalled();
    });

    it('takes a short name an Agent has as the Agent for the owner of the Task', async () => {
        const { post, notifications } = buildChat();
        const lookups = { mentionPeople: true, ownedAgentSlugs: new Map([['paul', 'a-paul']]) };

        const message = await post('@paul look', lookups);

        expect(message.mentions).toEqual([{ type: 'agent', id: 'a-paul', slug: 'paul' }]);
        expect(notifications.emit).not.toHaveBeenCalled();
    });

    it('takes it as the person for anybody else, whose own Agents start nothing here', async () => {
        const { post, notifications } = buildChat();
        const lookups = {
            mentionPeople: true,
            ownedAgentSlugs: new Map([
                ['marie', 'a-marie'],
                ['writer', 'a-writer'],
            ]),
        };

        const message = await post('@marie, see what @writer made', lookups, PAUL);

        expect(message.mentions).toEqual([
            { type: 'user', id: MARIE, slug: 'marie' },
            { type: 'agent', id: 'a-writer', slug: 'writer' },
        ]);
        expect(notifications.emit.mock.calls[0][2]).toEqual([MARIE]);
    });

    it('still saves the message when the people cannot be read', async () => {
        const failing = {
            mentionedIn: jest.fn().mockRejectedValue(new Error('down')),
        } as unknown as TaskMentionPeopleService;
        const { post } = buildChat(failing);

        await expect(post('@paul look')).resolves.toMatchObject({ body: '@paul look' });
    });

    it('tells only the person an edit adds', async () => {
        const { chat, post, notifications } = buildChat();
        const message = await post('Can you check, @marie?');
        const edit = (body: string) =>
            chat.edit(MARIE, message.id, body, { mentionPeople: true }, SCOPE);

        await edit('Can you check, @paul?');
        expect(notifications.emit).toHaveBeenCalledTimes(1);
        expect(notifications.emit.mock.calls[0][2]).toEqual([PAUL]);

        await edit('Can you check this today, @paul?');
        expect(notifications.emit).toHaveBeenCalledTimes(1);
    });
});

describe('who can be mentioned', () => {
    it('is only the owner on a Task without an Organization', async () => {
        const personal = { ...TASK, organizationId: null } as Task;

        const mentioned = await mentionPeople(personal).mentionedIn('@marie @paul', personal);

        expect([...mentioned.keys()]).toEqual(['marie']);
    });
});

describe('whom to pick from', () => {
    const agent = (slug: string, name: string): MentionableAgent =>
        ({ id: `a-${slug}`, slug, name, status: 'active' }) as MentionableAgent;

    it('lists the people first, then the Agents that match, names that start with it on top', async () => {
        const agents = [agent('price-lep', 'Price Lep'), agent('leo', 'Leo'), agent('ada', 'Ada')];

        const found = await mentionPeople().candidates(TASK, MARIE, 'le', agents);

        expect(found.map((candidate) => [candidate.type, candidate.slug])).toEqual([
            ['user', 'left'],
            ['user', 'paul'],
            ['agent', 'leo'],
            ['agent', 'price-lep'],
        ]);
        expect(found[1].name).toBe('Paul Martin');
    });

    it('leaves out a person whose short name an Agent has', async () => {
        const found = await mentionPeople().candidates(TASK, MARIE, '', [agent('paul', 'Paul')]);

        expect(found.map((candidate) => candidate.id)).toEqual(['u-left', 'a-paul']);
    });
});

describe('mentionedNames', () => {
    it('reads each name once and skips an @ inside a word', () => {
        expect(mentionedNames('(@paul) @marie-laurent, @paul! mail me@ada.example')).toEqual([
            'paul',
            'marie-laurent',
        ]);
    });
});
