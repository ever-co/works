import { randomUUID } from 'node:crypto';
import { ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { createDomainEventsDataSource } from '../../domain-events/__tests__/domain-events.test-helpers';
import { OrganizationRepository } from '../../database/repositories/organization.repository';
import { WorkMemberRepository } from '../../database/repositories/work-member.repository';
import { WorkRepository } from '../../database/repositories/work.repository';
import { AGENT_PERMISSIONS_DEFAULT, Agent, AgentScope } from '../../entities/agent.entity';
import { Organization } from '../../entities/organization.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { WorkMemberRole } from '../../entities/types';
import { User } from '../../entities/user.entity';
import { WorkMember } from '../../entities/work-member.entity';
import { Work } from '../../entities/work.entity';
import { WorkOwnershipService } from '../../services/work-ownership.service';
import { WorkMetricsReaderService } from '../work-metrics-reader.service';
import { WorkMetricsService } from '../work-metrics.service';

/** The tiles of a Work, counted on real SQLite rows. */
describe('WorkMetricsService (SQLite)', () => {
    const OWNER = randomUUID();
    const TEAMMATE = randomUUID();
    const STRANGER = randomUUID();
    const ORGANIZATION = randomUUID();

    let dataSource: DataSource;
    let works: WorkRepository;
    let service: WorkMetricsService;
    let company: string;
    let unregistered: string;

    const addUser = (id: string) =>
        dataSource.getRepository(User).insert({
            id,
            username: `user-${id}`,
            email: `${id}@example.com`,
            slug: `user-${id}`,
            password: 'unused',
        });
    const addWork = async (kind: Work['kind'], userId: string, organizationId?: string) => {
        const id = randomUUID();
        const slug = `work-${id}`;
        await dataSource
            .getRepository(Work)
            .insert({ id, name: slug, slug, description: slug, kind, userId, organizationId });
        return id;
    };
    const addMember = (workId: string, userId: string) =>
        dataSource
            .getRepository(WorkMember)
            .insert({ workId, userId, role: WorkMemberRole.VIEWER });

    beforeAll(async () => {
        dataSource = await createDomainEventsDataSource();
        works = new WorkRepository(dataSource.getRepository(Work));
        const members = new WorkMemberRepository(dataSource.getRepository(WorkMember));
        const ownership = new WorkOwnershipService(works, members);
        service = new WorkMetricsService(
            ownership,
            new WorkMetricsReaderService(
                ownership,
                dataSource.getRepository(Agent),
                dataSource.getRepository(Task),
            ),
            members,
            works,
            new OrganizationRepository(dataSource.getRepository(Organization)),
        );

        for (const id of [OWNER, TEAMMATE, STRANGER]) await addUser(id);
        company = await addWork('company', OWNER);
        unregistered = await addWork('company', OWNER);
        await dataSource.getRepository(Organization).insert({
            id: ORGANIZATION,
            tenantId: randomUUID(),
            slug: 'garden',
            displayName: 'Garden',
            linkedWorkId: company,
        });
        const shared = await addWork('blog', OWNER, ORGANIZATION);
        await addWork('website', OWNER, ORGANIZATION);
        await addWork('website', OWNER);
        await addWork('directory', STRANGER, ORGANIZATION);
        await addMember(company, TEAMMATE);
        await addMember(shared, TEAMMATE);
        await dataSource.getRepository(Agent).insert({
            userId: OWNER,
            scope: AgentScope.WORK,
            workId: company,
            scopeTargetId: company,
            name: 'Bookkeeper',
            slug: 'bookkeeper',
            permissions: AGENT_PERMISSIONS_DEFAULT,
        });
        await dataSource.getRepository(Task).insert({
            userId: OWNER,
            workId: company,
            slug: 'T-1',
            title: 'Send the invoices',
            status: TaskStatus.TODO,
            createdByType: 'user',
            createdById: OWNER,
        });
    });

    afterEach(() => jest.restoreAllMocks());

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('counts the Works, people, Agents and open Tasks of a company', async () => {
        expect(await service.readForWork(company, OWNER)).toEqual({
            workId: company,
            organizationId: ORGANIZATION,
            metrics: [
                { id: 'works-owned', state: 'ok', value: 2 },
                { id: 'team-members', state: 'ok', value: 2 },
                { id: 'agents', state: 'ok', value: 1 },
                { id: 'open-tasks', state: 'ok', value: 1 },
            ],
        });
    });

    it('counts for a member only the Works they may open', async () => {
        const { metrics } = await service.readForWork(company, TEAMMATE);
        expect(metrics[0]).toEqual({ id: 'works-owned', state: 'ok', value: 1 });
    });

    it('says that a company without an Organization has no Works to count', async () => {
        const { metrics, organizationId } = await service.readForWork(unregistered, OWNER);
        expect(organizationId).toBeNull();
        expect(metrics[0]).toEqual({
            id: 'works-owned',
            state: 'not_configured',
            reason: 'organizationMissing',
        });
    });

    it('never claims to know the users a site keeps itself', async () => {
        const blog = await addWork('blog', OWNER);
        expect((await service.readForWork(blog, OWNER)).metrics).toEqual([
            { id: 'registered-users', state: 'not_configured', reason: 'keptBySite' },
        ]);
    });

    it('answers the other numbers when one count fails', async () => {
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        jest.spyOn(works, 'countAllAccessible').mockRejectedValue(new Error('timeout'));

        const { metrics } = await service.readForWork(company, OWNER);

        expect(metrics[0]).toEqual({ id: 'works-owned', state: 'error', reason: 'readFailed' });
        expect(metrics.slice(1).every((metric) => metric.state === 'ok')).toBe(true);
    });

    it('refuses a Work of somebody else, and one that is gone', async () => {
        await expect(service.readForWork(company, STRANGER)).rejects.toThrow(ForbiddenException);
        await expect(service.readForWork(randomUUID(), OWNER)).rejects.toThrow(NotFoundException);
    });
});
