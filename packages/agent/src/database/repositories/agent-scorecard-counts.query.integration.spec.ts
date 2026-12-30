import { DataSource } from 'typeorm';
import { AgentRun } from '../../entities/agent-run.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { Task, TaskPriority, TaskStatus } from '../../entities/task.entity';
import { ENTITIES } from '../_entities-inventory';
import { countForScorecards } from './agent-scorecard-counts.query';

describe('countForScorecards', () => {
    const OWNER = '11111111-1111-4111-8111-111111111111';
    const WRITER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const EDITOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const IDLE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const DECEMBER = {
        from: new Date('2026-12-01T00:00:00.000Z'),
        to: new Date('2027-01-01T00:00:00.000Z'),
    };
    const FIRST_INSTANT = new Date('2026-12-01T00:00:00.000Z');
    const LAST_INSTANT = new Date('2026-12-31T23:59:59.999Z');
    const BEFORE = new Date('2026-11-30T23:59:59.999Z');
    const AFTER = new Date('2027-01-01T00:00:00.000Z');

    let dataSource: DataSource;
    let slugSeq = 0;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(TaskAssignee).clear();
        await dataSource.query('DELETE FROM tasks');
        await dataSource.getRepository(AgentRun).clear();
    });

    async function run(status: AgentRun['status'], finishedAt: Date, agentId = WRITER) {
        const runs = dataSource.getRepository(AgentRun);
        await runs.save(
            runs.create({ agentId, userId: OWNER, triggerKind: 'task', status, finishedAt }),
        );
    }

    async function task(over: Partial<Task>, assignees: string[] = [WRITER]) {
        slugSeq += 1;
        const tasks = dataSource.getRepository(Task);
        const saved = await tasks.save(
            tasks.create({
                userId: OWNER,
                slug: `T-${slugSeq}`,
                title: `Task ${slugSeq}`,
                status: TaskStatus.DONE,
                priority: TaskPriority.P3,
                createdByType: 'user',
                createdById: OWNER,
                ...over,
            } as Partial<Task>),
        );
        const links = dataSource.getRepository(TaskAssignee);
        for (const assigneeId of assignees) {
            await links.save(links.create({ taskId: saved.id, assigneeType: 'agent', assigneeId }));
        }
    }

    const count = async (source: Parameters<typeof countForScorecards>[1]) =>
        Object.fromEntries(
            await countForScorecards(dataSource.manager, source, [WRITER, EDITOR, IDLE], DECEMBER),
        );

    it('counts the runs that completed inside the period', async () => {
        await run('completed', FIRST_INSTANT);
        await run('completed', LAST_INSTANT);
        await run('completed', BEFORE);
        await run('completed', AFTER);
        await run('failed', FIRST_INSTANT);
        await run('completed', LAST_INSTANT, EDITOR);

        await expect(count('runs-completed')).resolves.toEqual({ [WRITER]: 2, [EDITOR]: 1 });
    });

    it('counts the Tasks done by the Agents that work on them', async () => {
        await task({ completedAt: FIRST_INSTANT });
        await task({ completedAt: LAST_INSTANT }, [WRITER, EDITOR]);
        await task({ completedAt: LAST_INSTANT, agentId: WRITER }, []);
        await task({ completedAt: LAST_INSTANT, agentId: WRITER }, [EDITOR]);
        await task({ completedAt: BEFORE });
        await task({ completedAt: AFTER });
        await task({ completedAt: LAST_INSTANT, status: TaskStatus.IN_PROGRESS });

        await expect(count('tasks-done')).resolves.toEqual({ [WRITER]: 3, [EDITOR]: 2 });
    });

    it('counts a pull request when it was seen merged, also when its Task goes on', async () => {
        const merged = { prNumber: 7, prState: 'merged', status: TaskStatus.IN_REVIEW };
        await task({ ...merged, ciCheckedAt: FIRST_INSTANT });
        await task({ ...merged, status: TaskStatus.DONE, completedAt: LAST_INSTANT });
        await task({ ...merged, ciCheckedAt: BEFORE });
        await task({ ...merged, ciCheckedAt: AFTER });
        await task({ ...merged, prState: 'open', ciCheckedAt: LAST_INSTANT });

        await expect(count('prs-merged')).resolves.toEqual({ [WRITER]: 2 });
    });
});
