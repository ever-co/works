import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Task, TaskStatus } from '../../entities/task.entity';
import { User } from '../../entities/user.entity';
import { TaskRepository } from './task.repository';

describe.each(agentTestDatabaseEngines())(
    "an imported Task's finish time ($name)",
    ({ options }) => {
        let dataSource: DataSource;
        let userId: string;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'finish-time-owner',
                    email: 'finish-time-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        it('is written as its finish time and its last change', async () => {
            const rows = dataSource.getRepository(Task);
            const task = await rows.save(
                rows.create({
                    userId,
                    slug: 'T-FINISH-1',
                    title: 'Send the spring newsletter',
                    status: TaskStatus.DONE,
                    createdByType: 'user',
                    createdById: userId,
                } as Partial<Task>),
            );
            const finishedAt = new Date('2025-06-30T08:15:00.000Z');

            await new TaskRepository(rows).restoreFinishTime(task.id, finishedAt);

            const stored = await rows.findOneByOrFail({ id: task.id });
            expect(stored.completedAt?.toISOString()).toBe('2025-06-30T08:15:00.000Z');
            expect(stored.updatedAt.toISOString()).toBe('2025-06-30T08:15:00.000Z');
        });
    },
);
