import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { createDomainEventsDataSource } from '../../domain-events/__tests__/domain-events.test-helpers';
import { WorkMemberRepository } from '../../database/repositories/work-member.repository';
import type { WorkRepository } from '../../database/repositories/work.repository';
import { AgentMembership } from '../../entities/agent-membership.entity';
import {
    AGENT_PERMISSIONS_DEFAULT,
    Agent,
    AgentScope,
    AgentStatus,
} from '../../entities/agent.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { WorkMember } from '../../entities/work-member.entity';
import type { Work } from '../../entities/work.entity';
import { WorkMemberRole } from '../../entities/types';
import { WorkOwnershipService } from '../../services/work-ownership.service';
import { WorkMetricsReaderService } from '../work-metrics-reader.service';

/** The platform's own numbers about one Work, counted on real SQLite. */
describe('WorkMetricsReaderService (SQLite)', () => {
    const OWNER = randomUUID();
    const TEAMMATE = randomUUID();
    const STRANGER = randomUUID();
    const WORK_ID = randomUUID();
    const OTHER_WORK_ID = randomUUID();
    const work = {
        id: WORK_ID,
        userId: OWNER,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
    } as Work;

    let dataSource: DataSource;
    let reader: WorkMetricsReaderService;

    const addAgent = (workId: string, status: AgentStatus) => {
        const name = randomUUID();
        return dataSource.getRepository(Agent).insert({
            userId: OWNER,
            scope: AgentScope.WORK,
            workId,
            scopeTargetId: workId,
            name,
            slug: name,
            permissions: AGENT_PERMISSIONS_DEFAULT,
            status,
        });
    };
    const addTask = (workId: string, status: TaskStatus, hiddenFromBoard = false) =>
        dataSource.getRepository(Task).insert({
            userId: OWNER,
            workId,
            slug: `T-${randomUUID()}`,
            title: 'Write the messaging',
            status,
            hiddenFromBoard,
            createdByType: 'user',
            createdById: OWNER,
        });

    beforeAll(async () => {
        dataSource = await createDomainEventsDataSource();
        const works = {
            findByIdForAccess: async (id: string) => (id === WORK_ID ? work : null),
        } as unknown as WorkRepository;
        const members = new WorkMemberRepository(dataSource.getRepository(WorkMember));
        reader = new WorkMetricsReaderService(
            new WorkOwnershipService(works, members),
            dataSource.getRepository(Agent),
            dataSource.getRepository(Task),
        );
        await dataSource.getRepository(WorkMember).insert({
            workId: WORK_ID,
            userId: TEAMMATE,
            role: WorkMemberRole.VIEWER,
        });
        await addAgent(WORK_ID, AgentStatus.DRAFT);
        await addAgent(WORK_ID, AgentStatus.ACTIVE);
        await addAgent(WORK_ID, AgentStatus.ARCHIVED);
        await addAgent(OTHER_WORK_ID, AgentStatus.ACTIVE);
        await addTask(WORK_ID, TaskStatus.TODO);
        await addTask(WORK_ID, TaskStatus.BACKLOG);
        await addTask(WORK_ID, TaskStatus.IN_REVIEW);
        await addTask(WORK_ID, TaskStatus.DONE);
        await addTask(WORK_ID, TaskStatus.CANCELLED);
        await addTask(WORK_ID, TaskStatus.TODO, true);
        await addTask(OTHER_WORK_ID, TaskStatus.TODO);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('counts the agents of the Work that are not archived', async () => {
        expect(await reader.read('agents', work)).toMatchObject({ value: 2, unit: 'count' });
    });

    it('counts an agent lent to the Work once, even one that was made for it', async () => {
        const agents = dataSource.getRepository(Agent);
        const lend = (agentId: string) =>
            dataSource
                .getRepository(AgentMembership)
                .insert({ agentId, targetType: 'work', targetId: WORK_ID });
        const ofOtherWork = await agents.findOneByOrFail({ workId: OTHER_WORK_ID });
        const ofThisWork = await agents.findOneByOrFail({
            workId: WORK_ID,
            status: AgentStatus.ACTIVE,
        });
        await lend(ofOtherWork.id);
        await lend(ofThisWork.id);

        expect(await reader.read('agents', work)).toMatchObject({ value: 3 });

        await dataSource.getRepository(AgentMembership).clear();
    });

    it('counts the open Tasks its board shows', async () => {
        expect(await reader.read('open-tasks', work)).toMatchObject({ value: 3, unit: 'count' });
    });

    it('counts whole days since the Work was created', async () => {
        const createdAt = new Date(Date.now() - 27.5 * 24 * 60 * 60 * 1000);
        const sample = await reader.read('days-active', { id: WORK_ID, createdAt });
        expect(sample).toMatchObject({ value: 27, unit: 'days' });
    });

    it('shows the Work to its owner and its members, and to nobody else', async () => {
        expect(await reader.findVisibleWork(WORK_ID, OWNER)).toBe(work);
        expect(await reader.findVisibleWork(WORK_ID, TEAMMATE)).toBe(work);
        expect(await reader.findVisibleWork(WORK_ID, STRANGER)).toBeNull();
        expect(await reader.findVisibleWork(OTHER_WORK_ID, OWNER)).toBeNull();
        expect(await reader.findVisibleWork('not-an-id', OWNER)).toBeNull();
    });
});
