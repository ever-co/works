import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { AgentRunLog } from '../../entities/agent-run-log.entity';
import { Task } from '../../entities/task.entity';
import { TaskChatMessage } from '../../entities/task-chat-message.entity';
import { User } from '../../entities/user.entity';
import { AgentRunLogRepository } from './agent-run-log.repository';
import { TaskChatMessageRepository } from './task-side.repositories';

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
    },
);
