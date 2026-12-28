import { DataSource, Repository } from 'typeorm';
import { INBOX_DECISION_SWEEP_MAX } from '@ever-works/contracts';
import { ENTITIES } from '../_entities-inventory';
import { User } from '../../entities/user.entity';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { AgentRun } from '../../entities/agent-run.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { InboxItem } from '../../entities/inbox-item.entity';
import { InboxService } from '../../inbox/inbox.service';
import { InboxItemRepository } from './inbox-item.repository';

/**
 * Putting decisions aside (AW-03 FR-43 to FR-49), on a real SQL engine: the
 * filters, the oldest-first cap, the guard against an answer that arrives
 * meanwhile, and which decisions count as "their work is gone" are all SQL.
 */
describe('InboxItemRepository — putting decisions aside (integration)', () => {
    let dataSource: DataSource;
    let items: Repository<InboxItem>;
    let repository: InboxItemRepository;
    let service: InboxService;
    let setAwaitingInput: jest.Mock;

    let userId: string;
    let otherUserId: string;
    let agentId: string;
    let taskId: string;

    const DELETED_TASK_ID = '55555555-5555-4555-8555-555555555555';

    let clock = Date.parse('2026-08-01T00:00:00.000Z');
    const nextDate = () => new Date((clock += 60_000));

    async function seedItem(overrides: Partial<InboxItem> = {}): Promise<InboxItem> {
        return items.save(
            items.create({
                userId,
                kind: 'question',
                title: 'A question',
                body: 'A question',
                sourceType: 'agent-run',
                status: 'open',
                unread: true,
                createdAt: nextDate(),
                ...overrides,
            } as Partial<InboxItem>),
        );
    }

    async function seedRun(overrides: Partial<AgentRun>): Promise<string> {
        const runs = dataSource.getRepository(AgentRun);
        const run = await runs.save(
            runs.create({
                userId,
                agentId,
                triggerKind: 'task',
                status: 'completed',
                gateAttempts: 0,
                persistent: false,
                awaitingInput: false,
                interruptRequested: false,
                ...overrides,
            } as Partial<AgentRun>),
        );
        return run.id;
    }

    const stored = (id: string) => items.findOneByOrFail({ id });

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        items = dataSource.getRepository(InboxItem);
        repository = new InboxItemRepository(items);

        const users = dataSource.getRepository(User);
        const makeUser = async (username: string) => {
            const user = await users.save(
                users.create({
                    username,
                    email: `${username}@example.com`,
                    password: 'x',
                } as Partial<User>),
            );
            return user.id;
        };
        userId = await makeUser('owner');
        otherUserId = await makeUser('stranger');

        const agents = dataSource.getRepository(Agent);
        const agent = await agents.save(
            agents.create({
                userId,
                scope: AgentScope.TENANT,
                name: 'Researcher',
                slug: 'researcher',
                status: AgentStatus.ACTIVE,
                permissions: {},
            } as Partial<Agent>),
        );
        agentId = agent.id;

        const tasks = dataSource.getRepository(Task);
        const task = await tasks.save(
            tasks.create({
                userId,
                slug: 'T-1',
                title: 'Task T-1',
                status: TaskStatus.TODO,
                createdByType: 'user',
                createdById: userId,
            } as Partial<Task>),
        );
        taskId = task.id;
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await items.clear();
        setAwaitingInput = jest.fn(async () => undefined);
        service = new InboxService(repository, { setAwaitingInput } as never);
    });

    describe('Archive all', () => {
        it('names the exact count and the oldest decisions first, up to the cap', async () => {
            const oldest = await seedItem();
            const second = await seedItem({ kind: 'approval', sourceType: 'proposal' });
            await seedItem();
            await seedItem({ kind: 'notice', sourceType: 'system' });
            await seedItem({ status: 'answered', answeredAt: new Date() });
            await seedItem({ userId: otherUserId });

            await expect(repository.findOldestOpenDecisionIds(userId, {}, 2)).resolves.toEqual({
                total: 3,
                ids: [oldest.id, second.id],
            });
        });

        it('keeps to the filters of the queue', async () => {
            await seedItem({ title: 'Which supplier?' });
            const budget = await seedItem({ title: 'Raise the budget?', kind: 'escalation' });

            await expect(
                service.previewArchiveAll(userId, { kind: 'escalation', search: 'BUDGET' }),
            ).resolves.toEqual({ total: 1, ids: [budget.id] });
            await expect(service.previewArchiveAll(userId, { kind: 'notice' })).resolves.toEqual({
                total: 0,
                ids: [],
            });
        });

        it('archives what is still open and counts the rest as skipped', async () => {
            const open = await seedItem();
            const fleet = await seedItem({
                sourceType: 'fleet-run',
                agentRunId: await seedRun({ awaitingInput: true }),
            });
            const answered = await seedItem({
                status: 'answered',
                answeredAt: new Date(),
                answerText: 'Keep both',
            });
            const foreign = await seedItem({ userId: otherUserId });

            await expect(
                service.archiveDecisions(userId, [
                    open.id,
                    open.id,
                    fleet.id,
                    answered.id,
                    foreign.id,
                ]),
            ).resolves.toEqual({ archived: 2, skipped: 2 });

            expect(await stored(open.id)).toMatchObject({
                status: 'archived',
                archivedReason: 'bulk',
                answeredAt: null,
            });
            expect(await stored(answered.id)).toMatchObject({
                status: 'answered',
                answerText: 'Keep both',
            });
            expect((await stored(foreign.id)).status).toBe('open');
            // As with a single archive: the computer's run stops waiting.
            expect(setAwaitingInput).toHaveBeenCalledTimes(1);
            expect(setAwaitingInput).toHaveBeenCalledWith(fleet.agentRunId, false);
        });
    });

    describe('the automatic clean-up', () => {
        it('takes a decision only when its run was cancelled AND its Task was deleted', async () => {
            const cancelledGone = await seedRun({ status: 'cancelled', taskId: DELETED_TASK_ID });
            const cancelledAlive = await seedRun({ status: 'cancelled', taskId });
            const waitingGone = await seedRun({ awaitingInput: true, taskId: DELETED_TASK_ID });
            const cancelledTaskless = await seedRun({ status: 'cancelled', taskId: null });

            const viaRun = await seedItem({ agentRunId: cancelledGone });
            const viaOwnLink = await seedItem({
                agentRunId: cancelledTaskless,
                taskId: DELETED_TASK_ID,
            });
            const kept = [
                await seedItem({ agentRunId: cancelledAlive }),
                await seedItem({ agentRunId: waitingGone }),
                await seedItem({ agentRunId: cancelledTaskless }),
                await seedItem({ taskId: DELETED_TASK_ID }),
                await seedItem({ agentRunId: cancelledGone, kind: 'notice' }),
            ];

            await expect(service.archiveSourceGoneDecisions()).resolves.toBe(2);

            for (const gone of [viaRun, viaOwnLink]) {
                expect(await stored(gone.id)).toMatchObject({
                    status: 'archived',
                    archivedReason: 'source-gone',
                });
            }
            for (const item of kept) {
                expect((await stored(item.id)).status).toBe('open');
            }
        });

        it('leaves a decision alone once a person brought it back', async () => {
            const agentRunId = await seedRun({ status: 'cancelled', taskId: DELETED_TASK_ID });
            const item = await seedItem({ agentRunId });
            await service.archiveSourceGoneDecisions();

            const restored = await service.setArchived(item.id, userId, false);
            expect(restored).toMatchObject({ status: 'open', archivedReason: null });
            await expect(service.archiveSourceGoneDecisions()).resolves.toBe(0);
            expect((await stored(item.id)).status).toBe('open');

            // Archived by hand afterwards, it says so.
            const again = await service.setArchived(item.id, userId, true);
            expect(again).toMatchObject({ status: 'archived', archivedReason: 'user' });
        });

        it('stops at its limit per pass, oldest first', async () => {
            const agentRunId = await seedRun({ status: 'cancelled', taskId: DELETED_TASK_ID });
            const first = await seedItem({ agentRunId });
            const second = await seedItem({ agentRunId });

            const taken = await repository.archiveSourceGoneDecisions(1);

            expect(taken.map((row) => row.id)).toEqual([first.id]);
            expect((await stored(second.id)).status).toBe('open');
            expect(INBOX_DECISION_SWEEP_MAX).toBe(500);
        });
    });
});
