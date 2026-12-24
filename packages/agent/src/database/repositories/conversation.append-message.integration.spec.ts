import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Conversation } from '../../entities/conversation.entity';
import { ConversationMessage } from '../../entities/conversation-message.entity';
import { User } from '../../entities/user.entity';
import { ConversationRepository } from './conversation.repository';

/**
 * A message stored by `appendMessage` must be read back after the cursor of
 * the message before it, once. The stream pages with a millisecond cursor,
 * so a time the database wrote itself (microseconds on Postgres, whole
 * seconds on SQLite) re-serves the cursor's own message or skips the next.
 */
describe.each(agentTestDatabaseEngines())(
    'ConversationRepository.appendMessage ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let conversations: ConversationRepository;
        let userId: string;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'append-message-owner',
                    email: 'append-message-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
            conversations = new ConversationRepository(
                dataSource.getRepository(Conversation),
                dataSource.getRepository(ConversationMessage),
            );
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function nextMillisecond(): Promise<void> {
            await new Promise((resolve) => setTimeout(resolve, 5));
        }

        it('serves the next message after the cursor of the one before it, and that one only', async () => {
            const conversation = await conversations.create({ userId, title: 'Launch plan' });
            await conversations.appendMessage({
                conversationId: conversation.id,
                role: 'user',
                content: 'Draft the launch note',
            });
            const [first] = await conversations.findMessagesAfter(conversation.id, null, 10);
            await nextMillisecond();
            const second = await conversations.appendMessage({
                conversationId: conversation.id,
                role: 'assistant',
                content: 'Here is a first draft',
            });

            const after = await conversations.findMessagesAfter(
                conversation.id,
                { id: first.id, createdAt: first.createdAt },
                10,
            );

            expect(after.map((message) => message.id)).toEqual([second.id]);
        });
    },
);
