import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { ActivityLog } from '../../entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '../../entities/activity-log.types';
import { AgentRunLog } from '../../entities/agent-run-log.entity';
import { Conversation } from '../../entities/conversation.entity';
import { ConversationMessage } from '../../entities/conversation-message.entity';
import { EmailMessage } from '../../entities/email-message.entity';
import { Task } from '../../entities/task.entity';
import { TaskChatMessage } from '../../entities/task-chat-message.entity';
import { TenantEmailAddress } from '../../entities/tenant-email-address.entity';
import { User } from '../../entities/user.entity';
import { DefaultInboundEmailDispatcher } from '../../notifications/default-inbound-email-dispatcher.service';
import { ActivityLogRepository } from './activity-log.repository';
import type { AgentEmailAssignmentRepository } from './agent-email-assignment.repository';
import { AgentRunLogRepository } from './agent-run-log.repository';
import { ConversationRepository } from './conversation.repository';
import type { EmailConversationRepository } from './email-conversation.repository';
import { EmailMessageRepository } from './email-message.repository';
import { TaskChatMessageRepository } from './task-side.repositories';
import { TaskRepository } from './task.repository';
import type { TenantEmailAddressRepository } from './tenant-email-address.repository';

/**
 * A text a model or a computer wrote can carry a NUL character. PostgreSQL
 * refuses it in a text column, so the whole write failed and the text was
 * lost. Each repository stores the text without it.
 */
describe.each(agentTestDatabaseEngines())(
    'texts stored without the NUL character ($name)',
    ({ options }) => {
        const RUN_ID = '7a1c3e52-4b8d-4f06-9e2a-5d7b1c0f3a91';

        let dataSource: DataSource;
        let userId: string;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'stored-text-owner',
                    email: 'stored-text-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        it('stores a run log line without it', async () => {
            const rows = dataSource.getRepository(AgentRunLog);
            const logs = new AgentRunLogRepository(rows);

            const row = await logs.append({
                runId: RUN_ID,
                level: 'INFO',
                step: 'assistant-message',
                message: 'Read the changelog:\u0000 three entries added.',
            });

            const stored = await rows.findOneByOrFail({ id: row.id });
            expect(stored.message).toBe('Read the changelog: three entries added.');
        });

        it('stores a Task comment and its edits without it', async () => {
            const tasks = dataSource.getRepository(Task);
            const task = await tasks.save(
                tasks.create({
                    userId,
                    slug: 'T-NUL-1',
                    title: 'Publish the release notes',
                    createdByType: 'user',
                    createdById: userId,
                } as Partial<Task>),
            );
            const rows = dataSource.getRepository(TaskChatMessage);
            const comments = new TaskChatMessageRepository(rows);

            const comment = await comments.create({
                taskId: task.id,
                authorType: 'agent',
                authorId: userId,
                body: 'The build passed.\u0000 Notes are ready.',
            });
            expect((await rows.findOneByOrFail({ id: comment.id })).body).toBe(
                'The build passed. Notes are ready.',
            );

            await comments.updateBody(comment.id, 'Notes are\u0000 published.');
            expect((await rows.findOneByOrFail({ id: comment.id })).body).toBe(
                'Notes are published.',
            );

            await comments.updateBodyAndMentions(comment.id, 'Published\u0000 twice.', null);
            expect((await rows.findOneByOrFail({ id: comment.id })).body).toBe('Published twice.');
        });

        it("stores a Task's title and description, and their update, without it", async () => {
            const rows = dataSource.getRepository(Task);
            const tasks = new TaskRepository(rows);

            const task = await tasks.create({
                userId,
                slug: 'T-NUL-2',
                title: 'Rotate\u0000 the keys',
                description: 'Every\u0000 key older than a year.',
                createdByType: 'user',
                createdById: userId,
            });
            const created = await rows.findOneByOrFail({ id: task.id });
            await tasks.updateById(task.id, {
                title: 'Rotate the old\u0000 keys',
                description: 'Every key older\u0000 than a month.',
            });
            const updated = await rows.findOneByOrFail({ id: task.id });

            expect([created.title, created.description]).toEqual([
                'Rotate the keys',
                'Every key older than a year.',
            ]);
            expect([updated.title, updated.description]).toEqual([
                'Rotate the old keys',
                'Every key older than a month.',
            ]);
        });

        it('stores chat messages without it', async () => {
            const messages = dataSource.getRepository(ConversationMessage);
            const conversations = new ConversationRepository(
                dataSource.getRepository(Conversation),
                messages,
            );
            const conversation = await conversations.create({ userId, title: 'Release week' });

            const [appended] = await conversations.appendMessages([
                {
                    conversationId: conversation.id,
                    role: 'assistant',
                    content: 'Here is the summary:\u0000 two fixes shipped.',
                },
            ]);
            const single = await conversations.appendMessage({
                conversationId: conversation.id,
                role: 'assistant',
                content: 'One more\u0000 fix.',
            });
            const inserted = await conversations.insertMessage({
                conversationId: conversation.id,
                role: 'assistant',
                authorType: 'agent',
                content: 'Done.\u0000',
            });

            const stored = await Promise.all(
                [appended, single, inserted].map((message) =>
                    messages.findOneByOrFail({ id: message.id }),
                ),
            );
            expect(stored.map((message) => message.content)).toEqual([
                'Here is the summary: two fixes shipped.',
                'One more fix.',
                'Done.',
            ]);
        });

        it('stores an activity summary and its update without it', async () => {
            const rows = dataSource.getRepository(ActivityLog);
            const activity = new ActivityLogRepository(rows);

            const entry = await activity.create({
                userId,
                actionType: ActivityActionType.GENERATION,
                action: 'item_submitted',
                status: ActivityStatus.COMPLETED,
                summary: 'New item:\u0000 Weekly planner',
            });
            expect((await rows.findOneByOrFail({ id: entry.id })).summary).toBe(
                'New item: Weekly planner',
            );

            await activity.update(entry.id, { summary: 'Item\u0000 approved' });
            expect((await rows.findOneByOrFail({ id: entry.id })).summary).toBe('Item approved');

            await activity.update(entry.id, { status: ActivityStatus.FAILED });
            const kept = await rows.findOneByOrFail({ id: entry.id });
            expect(kept.summary).toBe('Item approved');
            expect(kept.status).toBe(ActivityStatus.FAILED);
        });

        it('stores an email subject and body without it', async () => {
            const addresses = dataSource.getRepository(TenantEmailAddress);
            const address = await addresses.save(
                addresses.create({
                    userId,
                    address: 'nova@agents.example.com',
                    direction: 'both',
                    pluginId: 'postmark',
                    providerSettings: {},
                } as Partial<TenantEmailAddress>),
            );
            const rows = dataSource.getRepository(EmailMessage);
            const emails = new EmailMessageRepository(rows);

            const entry = emails.create({
                userId,
                emailAddressId: address.id,
                direction: 'inbound',
                pluginId: 'postmark',
                from: 'ada@example.com',
                toAddresses: ['nova@agents.example.com'],
                subject: 'Invoice\u0000 attached',
                bodyText: 'See the\u0000 file.',
                bodyHtml: '<p>See the\u0000 file.</p>',
                status: 'received',
            } as Partial<EmailMessage>);
            await emails.save(entry);

            const stored = await rows.findOneByOrFail({ id: entry.id });
            expect([stored.subject, stored.bodyText, stored.bodyHtml]).toEqual([
                'Invoice attached',
                'See the file.',
                '<p>See the file.</p>',
            ]);
        });

        it("stores a failed send's reason without it", async () => {
            const addresses = dataSource.getRepository(TenantEmailAddress);
            const address = await addresses.save(
                addresses.create({
                    userId,
                    address: 'mail@agents.example.com',
                    direction: 'both',
                    pluginId: 'postmark',
                    providerSettings: {},
                } as Partial<TenantEmailAddress>),
            );
            const rows = dataSource.getRepository(EmailMessage);
            const emails = new EmailMessageRepository(rows);
            const entry = emails.create({
                userId,
                emailAddressId: address.id,
                direction: 'outbound',
                pluginId: 'postmark',
                from: 'mail@agents.example.com',
                toAddresses: ['ada@example.com'],
                subject: 'Update',
                bodyText: 'Hello.',
                status: 'sending',
            } as Partial<EmailMessage>);
            await emails.save(entry);

            await emails.transitionStatus(entry.id, ['sending'], 'failed', {
                failureReason: 'provider said\u0000 no',
            });

            const stored = await rows.findOneByOrFail({ id: entry.id });
            expect([stored.status, stored.failureReason]).toEqual(['failed', 'provider said no']);
        });

        it('stores an inbound sender address and its ids with U+FFFD in its place', async () => {
            const addresses = dataSource.getRepository(TenantEmailAddress);
            const address = await addresses.save(
                addresses.create({
                    userId,
                    address: 'desk@agents.example.com',
                    direction: 'inbound',
                    pluginId: 'postmark',
                    providerSettings: {},
                } as Partial<TenantEmailAddress>),
            );
            const rows = dataSource.getRepository(EmailMessage);
            const dispatcher = new DefaultInboundEmailDispatcher(
                { findById: async () => address } as unknown as TenantEmailAddressRepository,
                {
                    findByEmailAddress: async () => [
                        { agentId: RUN_ID, dispatchMode: 'task-spawn' },
                    ],
                } as unknown as AgentEmailAssignmentRepository,
                new EmailMessageRepository(rows),
                {} as EmailConversationRepository,
                { spawnTaskForInboundEmail: async () => null },
            );

            await dispatcher.dispatch({
                pluginId: 'postmark',
                recipient: { emailAddressId: address.id, userId },
                providerMessageId: 'pm-nul-sender',
                from: 'ow\u0000ner@example.com',
                to: ['desk@agents.example.com'],
                subject: 'Hello',
                bodyText: 'Hi.',
                receivedAt: new Date('2026-12-23T12:00:00Z'),
                messageIdHeader: 'own\u0000@example.com',
                inReplyTo: 'parent\u0000@example.com',
            });

            const stored = await rows.findOneByOrFail({ providerMessageId: 'pm-nul-sender' });
            expect([stored.from, stored.messageIdHeader, stored.inReplyTo]).toEqual([
                'ow\ufffdner@example.com',
                'own\ufffd@example.com',
                'parent\ufffd@example.com',
            ]);
        });
    },
);
