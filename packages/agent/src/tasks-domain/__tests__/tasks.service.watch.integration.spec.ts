import { randomUUID } from 'crypto';
import { DataSource, type ObjectLiteral, type Repository } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { TaskRepository } from '../../database/repositories/task.repository';
import { TaskWatcherRepository } from '../../database/repositories/task-side.repositories';
import { UserRepository } from '../../database/repositories/user.repository';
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
import { TaskNotificationService } from '../task-notification.service';
import { TasksService } from '../tasks.service';

/**
 * Marie owns a Task her whole Organization may read. Paul, a colleague who has nothing to do with
 * it, watches it from the Task page.
 */
describe('watching a Task by oneself', () => {
    let dataSource: DataSource;
    let tasks: TasksService;
    let notices: TaskNotificationService;
    let sendNotice: jest.Mock;
    let marie: string;
    let paul: string;
    let taskId: string;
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
    const setVisibility = (visibility: string) =>
        repo(Task).update(taskId, { visibility } as Partial<Task>);
    const moved = () =>
        notices.emit('task_status_changed', {
            taskId,
            taskSlug: 'T-1',
            taskTitle: 'Publish the prices',
            fromStatus: 'todo',
            toStatus: 'done',
        });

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
        const task = await save(Task, {
            ...scope,
            userId: marie,
            slug: 'T-1',
            title: 'Publish the prices',
            createdByType: 'user',
            createdById: marie,
            visibility: 'organization',
        });
        taskId = task.id;

        const policy = new RecordAccessPolicy(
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
        const watchers = new TaskWatcherRepository(repo(TaskWatcher));
        const dependencies: unknown[] = [];
        dependencies[0] = new TaskRepository(repo(Task));
        dependencies[19] = new UserRepository(repo(User));
        dependencies[25] = policy;
        dependencies[27] = watchers;
        tasks = new TasksService(...(dependencies as ConstructorParameters<typeof TasksService>));
        sendNotice = jest.fn().mockResolvedValue({});
        notices = new TaskNotificationService(watchers, { create: sendNotice } as never, policy);
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('a colleague watches, gets the notice, and stops', async () => {
        expect(await tasks.getWatchState(paul, taskId, scope)).toEqual({
            watching: false,
            count: 0,
            unwatchEndsAccess: false,
        });

        await tasks.watch(paul, taskId, scope);
        const again = await tasks.watch(paul, taskId, scope);
        expect(again).toEqual({ watching: true, count: 1, unwatchEndsAccess: false });

        await moved();
        expect(sendNotice.mock.calls.map(([notice]) => notice.userId)).toEqual([paul]);

        expect(await tasks.unwatch(paul, taskId, scope)).toMatchObject({
            watching: false,
            count: 0,
        });
    });

    it('is not told that somebody else was assigned', async () => {
        await tasks.watch(paul, taskId, scope);
        const context = { taskId, taskSlug: 'T-1', taskTitle: 'Publish the prices' };
        await notices.emit('task_assigned', context, [marie]);
        expect(sendNotice.mock.calls.map(([notice]) => notice.userId)).toEqual([marie]);
    });

    it('gives no right to read: a Task made private is closed to them and sends them nothing', async () => {
        await tasks.watch(paul, taskId, scope);
        await setVisibility('private');

        await expect(tasks.getWatchState(paul, taskId, scope)).rejects.toThrow('not found');
        await expect(tasks.getReadable(paul, taskId, scope)).rejects.toThrow('not found');
        await moved();
        expect(sendNotice).not.toHaveBeenCalled();
    });

    it('a watcher somebody added still reads a private Task, and is warned before leaving it', async () => {
        await tasks.watch(paul, taskId, scope);
        await tasks.addWatcher(marie, taskId, paul, scope);
        await setVisibility('private');

        expect(await tasks.getWatchState(paul, taskId, scope)).toEqual({
            watching: true,
            count: 1,
            unwatchEndsAccess: true,
        });
        await moved();
        expect(sendNotice).toHaveBeenCalledTimes(1);
    });

    it('knows who watches by their own choice, until they leave the workspace', async () => {
        const lena = await newUser('lena', scope.tenantId);
        await tasks.addWatcher(marie, taskId, lena, scope);
        await tasks.watch(paul, taskId, scope);
        expect(await tasks.listWatchersByChoice(marie, taskId, scope)).toEqual([paul]);

        await repo(User).update(paul, { tenantId: null });
        await repo(OrganizationMember).delete({ userId: paul });
        expect(await tasks.listWatchersByChoice(marie, taskId, scope)).toEqual([]);
    });

    it('refuses somebody who cannot read the Task', async () => {
        await setVisibility('private');
        await expect(tasks.watch(paul, taskId, scope)).rejects.toThrow('not found');
        expect(await repo(TaskWatcher).count()).toBe(0);
    });
});
