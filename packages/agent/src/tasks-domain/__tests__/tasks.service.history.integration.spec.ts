import { randomUUID } from 'crypto';
import { DataSource, type ObjectLiteral, type Repository } from 'typeorm';
import { ActivityLogService } from '../../activity-log/activity-log.service';
import { ENTITIES } from '../../database/_entities-inventory';
import { ActivityLogRepository } from '../../database/repositories/activity-log.repository';
import { TaskReviewerRepository } from '../../database/repositories/task-side.repositories';
import { TaskRepository } from '../../database/repositories/task.repository';
import { UserRepository } from '../../database/repositories/user.repository';
import { ActivityLog } from '../../entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '../../entities/activity-log.types';
import { Agent } from '../../entities/agent.entity';
import { Goal } from '../../entities/goal.entity';
import { Mission } from '../../entities/mission.entity';
import { Organization } from '../../entities/organization.entity';
import { OrganizationMember } from '../../entities/organization-member.entity';
import { Task } from '../../entities/task.entity';
import { TaskApprover } from '../../entities/task-approver.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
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

/** Paula owns the Task, Jan works on it with her. */
describe('the history of a Task', () => {
    let dataSource: DataSource;
    let tasks: TasksService;
    let paula: string;
    let jan: string;
    let task: Task;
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
    const moved = (userId: string, row: Partial<ActivityLog> = {}) =>
        save(ActivityLog, {
            ...scope,
            userId,
            actionType: ActivityActionType.TASK_TRANSITIONED,
            action: 'task_transitioned',
            status: ActivityStatus.COMPLETED,
            summary: 'moved',
            ipAddress: '203.0.113.7',
            details: {
                from: 'todo',
                to: 'in_review',
                resourceType: 'task',
                resourceId: task.id,
            },
            ...row,
        });
    const historyOf = (userId: string) => tasks.listHistory(userId, task.id, {}, scope);
    const idsOf = async (userId: string) => (await historyOf(userId)).data.map((row) => row.id);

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
        paula = await newUser('paula', tenant.id);
        jan = await newUser('jan', tenant.id);
        for (const userId of [paula, jan]) {
            await save(OrganizationMember, {
                ...scope,
                userId,
                role: 'member',
                invitedById: null,
                invitationId: null,
                joinedAt: new Date(),
            });
        }
        task = await save(Task, {
            ...scope,
            userId: paula,
            slug: 'T-1',
            title: 'Price list',
            createdByType: 'user',
            createdById: paula,
            visibility: 'organization',
        });

        const dependencies: unknown[] = [];
        dependencies[0] = new TaskRepository(repo(Task));
        dependencies[2] = new TaskReviewerRepository(repo(TaskReviewer));
        dependencies[8] = new ActivityLogService(
            new ActivityLogRepository(repo(ActivityLog)),
            undefined as never,
            undefined as never,
        );
        dependencies[19] = new UserRepository(repo(User));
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
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('shows the owner what a colleague did, by name and without their address', async () => {
        await moved(jan);

        const { data, meta } = await historyOf(paula);

        expect(meta.total).toBe(1);
        expect(data[0]).toMatchObject({
            actionType: 'task_transitioned',
            details: { from: 'todo', to: 'in_review' },
            actor: { kind: 'user', name: 'jan' },
        });
        expect(JSON.stringify(data)).not.toContain('203.0.113.7');
        expect(JSON.stringify(data)).not.toContain('example.com');
    });

    it('shows a colleague who may read the Task the whole history', async () => {
        const byPaula = await moved(paula);
        const byJan = await moved(jan);

        expect((await idsOf(jan)).sort()).toEqual([byPaula.id, byJan.id].sort());
    });

    it('leaves out rows of other workspaces and keeps the ones written without any', async () => {
        const otherOrganization = await save(Organization, {
            tenantId: scope.tenantId,
            slug: 'other-org',
            displayName: 'Other Org',
        });
        await moved(jan, { organizationId: otherOrganization.id });
        await moved(jan, { organizationId: null });
        await moved(paula, { organizationId: null });
        const unstamped = await moved(paula, { tenantId: null, organizationId: null });

        expect(await idsOf(jan)).toContain(unstamped.id);
        expect((await historyOf(jan)).data.map((row) => row.actor.name).sort()).toEqual([
            'jan',
            'jan',
            'paula',
        ]);
        expect(await idsOf(paula)).toHaveLength(2);
    });

    it('keeps the texts of a row to the person who wrote them', async () => {
        const details = {
            description: { before: 'the old wording', after: 'the new wording' },
            labels: { before: ['a'], after: ['a'] },
            resourceType: 'task',
            resourceId: task.id,
        };
        await moved(paula, { actionType: ActivityActionType.TASK_UPDATED, details });

        const forJan = (await historyOf(jan)).data[0].details;
        expect(forJan).toMatchObject({
            description: { after: null },
            labels: { before: null, after: null },
        });
        expect(JSON.stringify(forJan)).not.toContain('wording');
        expect((await historyOf(paula)).data[0].details).toMatchObject(details);
    });

    it('names an Agent that moved the Task, never the person it works for', async () => {
        await moved(paula, {
            actorKind: 'agent',
            actorAgentId: randomUUID(),
            actorLabel: 'Release Agent',
        });

        expect((await historyOf(jan)).data[0].actor).toEqual({
            kind: 'agent',
            name: 'Release Agent',
        });
    });

    it('says who was asked to review', async () => {
        await tasks.addReviewer(paula, task.id, 'user', jan, scope);

        const { data } = await historyOf(jan);
        expect(data[0]).toMatchObject({
            actionType: 'task_updated',
            details: { action: 'task.reviewer_added', name: 'jan' },
            actor: { kind: 'user', name: 'paula' },
        });
    });

    it('stays closed to somebody who may not read the Task', async () => {
        await repo(Task).update(task.id, { visibility: 'private' });
        await moved(jan);

        await expect(historyOf(jan)).rejects.toMatchObject({ status: 404 });
    });
});
