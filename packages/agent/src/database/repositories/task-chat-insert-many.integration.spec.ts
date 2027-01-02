import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Task } from '../../entities/task.entity';
import { TaskChatMessage } from '../../entities/task-chat-message.entity';
import { User } from '../../entities/user.entity';
import { TaskChatMessageRepository } from './task-side.repositories';

describe.each(agentTestDatabaseEngines())(
    'many Task chat messages written at once ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let userId: string;
        let taskId: string;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'chat-insert-owner',
                    email: 'chat-insert-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
            const tasks = dataSource.getRepository(Task);
            const task = await tasks.save(
                tasks.create({
                    userId,
                    slug: 'T-INSERT-1',
                    title: 'Order the garden benches',
                    createdByType: 'user',
                    createdById: userId,
                } as Partial<Task>),
            );
            taskId = task.id;
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        it('writes more than one group, keeping each time and dropping the NUL character', async () => {
            const rows = dataSource.getRepository(TaskChatMessage);
            const comments = new TaskChatMessageRepository(rows);
            const start = Date.parse('2026-03-01T09:00:00.000Z');
            const messages = Array.from({ length: 1203 }, (_, index) => ({
                taskId,
                authorType: 'user' as const,
                authorId: userId,
                body: `Note ${index + 1}\u0000`,
                createdAt: new Date(start + index * 60_000),
            }));

            const written = await comments.insertMany(messages);

            expect(written).toBe(1203);
            const stored = await rows.find({ where: { taskId }, order: { createdAt: 'ASC' } });
            expect(stored).toHaveLength(1203);
            expect(stored[0].body).toBe('Note 1');
            expect(stored[0].createdAt.toISOString()).toBe('2026-03-01T09:00:00.000Z');
            expect(stored[1202].body).toBe('Note 1203');
            expect(stored[1202].mentions ?? null).toBeNull();
        });
    },
);
