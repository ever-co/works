import { randomUUID } from 'crypto';
import { DataSource, type ObjectLiteral, type Repository } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { TaskRepository } from '../../database/repositories/task.repository';
import {
    TaskBlockRepository,
    TaskRelationRepository,
} from '../../database/repositories/task-side.repositories';
import { Agent } from '../../entities/agent.entity';
import { Goal } from '../../entities/goal.entity';
import { Mission } from '../../entities/mission.entity';
import { Organization } from '../../entities/organization.entity';
import { OrganizationMember } from '../../entities/organization-member.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { TaskApprover } from '../../entities/task-approver.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { TaskBlock } from '../../entities/task-block.entity';
import { TaskRelation } from '../../entities/task-relation.entity';
import { TaskReviewer } from '../../entities/task-reviewer.entity';
import { TaskWatcher } from '../../entities/task-watcher.entity';
import { Team } from '../../entities/team.entity';
import { TeamMember } from '../../entities/team-member.entity';
import { Tenant } from '../../entities/tenant.entity';
import { User } from '../../entities/user.entity';
import { Work } from '../../entities/work.entity';
import { WorkMember } from '../../entities/work-member.entity';
import { WorkProposal } from '../../entities/work-proposal.entity';
import { RecordAccessPolicy } from '../../record-visibility/record-access-policy.service';
import { TasksService } from '../tasks.service';

/** Marie's Tasks: the launch waits for the prices, which wait for the contract. */
describe('the links of a Task', () => {
    let dataSource: DataSource;
    let tasks: TasksService;
    let marie: string;
    let paul: string;
    let launch: Task;
    let prices: Task;
    let contract: Task;
    let scope: { tenantId: string; organizationId: string };

    const repo = <T extends ObjectLiteral>(entity: new () => T): Repository<T> =>
        dataSource.getRepository(entity);
    const save = <T extends ObjectLiteral>(entity: new () => T, row: object): Promise<T> =>
        repo(entity).save(repo(entity).create(row as T));

    const newUser = async (name: string, tenantId?: string) => {
        const user = await save(User, {
            username: name,
            email: `${name}-${randomUUID().slice(0, 8)}@example.com`,
            password: 'x',
            isActive: true,
            tenantId,
        });
        return user.id;
    };
    const newTask = (slug: string, title: string) =>
        save(Task, {
            ...scope,
            userId: marie,
            slug,
            title,
            createdByType: 'user',
            createdById: marie,
            visibility: 'organization',
        });
    const linksOf = async (userId: string, task: Task) => {
        const { links } = await tasks.listLinks(userId, task.id, scope);
        return links.map((link) => `${link.kind} ${link.task.slug}`);
    };

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        const tenantOwner = await newUser('tenant-owner');
        const tenant = await save(Tenant, {
            ownerUserId: tenantOwner,
            slug: 'acme',
            displayName: 'Acme',
        });
        const organization = await save(Organization, {
            tenantId: tenant.id,
            slug: 'acme-org',
            displayName: 'Acme Org',
        });
        scope = { tenantId: tenant.id, organizationId: organization.id };
        marie = await newUser('marie', tenant.id);
        paul = await newUser('paul', tenant.id);
        for (const userId of [marie, paul]) {
            await save(OrganizationMember, {
                ...scope,
                userId,
                role: 'member',
                invitedById: null,
                invitationId: null,
                joinedAt: new Date(),
            });
        }
        launch = await newTask('T-1', 'Launch the shop');
        prices = await newTask('T-2', 'Publish the prices');
        contract = await newTask('T-3', 'Sign the contract');

        const dependencies: unknown[] = [];
        dependencies[0] = new TaskRepository(repo(Task));
        dependencies[4] = new TaskBlockRepository(repo(TaskBlock));
        dependencies[5] = new TaskRelationRepository(repo(TaskRelation));
        dependencies[25] = new RecordAccessPolicy(
            repo(OrganizationMember),
            repo(Organization),
            repo(Tenant),
            repo(TeamMember),
            repo(Team),
            repo(WorkMember),
            repo(Work),
            repo(TaskAssignee),
            repo(TaskApprover),
            repo(TaskReviewer),
            repo(TaskWatcher),
            repo(Task),
            repo(Goal),
            repo(Mission),
            repo(WorkProposal),
            repo(Agent),
        );
        tasks = new TasksService(...(dependencies as ConstructorParameters<typeof TasksService>));

        await tasks.addBlocker(marie, launch.id, prices.id, scope);
        await tasks.addBlocker(marie, prices.id, contract.id, scope);
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('reads the same link from both ends', async () => {
        await tasks.addRelation(marie, contract.id, prices.id, 'follow-up', scope);

        expect(await linksOf(marie, launch)).toEqual(['blocked-by T-2']);
        expect((await linksOf(marie, prices)).sort()).toEqual([
            'blocked-by T-3',
            'blocks T-1',
            'followed-up-by T-3',
        ]);
        expect((await linksOf(marie, contract)).sort()).toEqual(['blocks T-2', 'follow-up-of T-2']);
    });

    it('lets a colleague read the links and only the owner change them', async () => {
        const forPaul = await tasks.listLinks(paul, prices.id, scope);
        expect(forPaul.canAdd).toBe(false);
        expect(forPaul.links.map((link) => link.canRemove)).toEqual([false, false]);

        const forMarie = await tasks.listLinks(marie, prices.id, scope);
        expect(forMarie.canAdd).toBe(true);
        expect(forMarie.links.map((link) => link.canRemove)).toEqual([true, true]);
    });

    it('counts a blocking Task the reader may not open, and never names it', async () => {
        await repo(Task).update(contract.id, { visibility: 'private' });

        const forPaul = await tasks.listLinks(paul, prices.id, scope);
        expect(forPaul.links.map((link) => link.task.slug)).toEqual(['T-1']);
        expect(forPaul.hiddenBlockers).toBe(1);
        expect(JSON.stringify(forPaul)).not.toContain(contract.id);
    });

    it.each([TaskStatus.DONE, TaskStatus.CANCELLED])(
        'no longer counts a hidden blocking Task that is %s',
        async (status) => {
            await repo(Task).update(contract.id, { visibility: 'private', status });

            const forPaul = await tasks.listLinks(paul, prices.id, scope);
            expect(forPaul.hiddenBlockers).toBe(0);
        },
    );

    it('refuses a link that would make the Tasks wait for each other', async () => {
        await expect(tasks.addBlocker(marie, contract.id, launch.id, scope)).rejects.toMatchObject({
            status: 409,
            response: { code: 'TASK_BLOCK_CYCLE' },
        });
        expect(await linksOf(marie, contract)).toEqual(['blocks T-2']);
    });

    it('still lets a sync turn a link around in two steps', async () => {
        await tasks.addBlocker(marie, prices.id, launch.id, scope, { allowCycle: true });
        expect((await linksOf(marie, launch)).sort()).toEqual(['blocked-by T-2', 'blocks T-2']);
    });
});
