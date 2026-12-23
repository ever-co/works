import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Task } from '../../entities/task.entity';
import { TaskChatMessage } from '../../entities/task-chat-message.entity';
import { User } from '../../entities/user.entity';
import { TaskChatMessageRepository } from './task-side.repositories';

describe.each(agentTestDatabaseEngines())(
    'the newest messages of a Task chat ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let taskId: string;
        let comments: TaskChatMessageRepository;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'chat-newest-owner',
                    email: 'chat-newest-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            const tasks = dataSource.getRepository(Task);
            const task = await tasks.save(
                tasks.create({
                    userId: user.id,
                    slug: 'T-CHAT-1',
                    title: 'Book the library room',
                    createdByType: 'user',
                    createdById: user.id,
                } as Partial<Task>),
            );
            taskId = task.id;
            const rows = dataSource.getRepository(TaskChatMessage);
            comments = new TaskChatMessageRepository(rows);
            for (const day of [1, 2, 3, 4, 5]) {
                await rows.save(
                    rows.create({
                        taskId,
                        authorType: 'user',
                        authorId: user.id,
                        body: `Message of December ${day}`,
                        createdAt: new Date(`2026-12-0${day}T09:00:00.000Z`),
                    }),
                );
            }
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        it('reads the newest messages, oldest of them first', async () => {
            const newest = await comments.findNewestByTaskId(taskId, 3);

            expect(newest.map((message) => message.body)).toEqual([
                'Message of December 3',
                'Message of December 4',
                'Message of December 5',
            ]);
        });

        it('counts every message of the Task', async () => {
            expect(await comments.countByTaskId(taskId)).toBe(5);
        });
    },
);
