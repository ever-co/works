import { randomUUID } from 'crypto';
import { DataSource, type ObjectLiteral, type Repository } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { TaskRepository } from '../../database/repositories/task.repository';
import {
    TaskApproverRepository,
    TaskAssigneeRepository,
    TaskAttachmentRepository,
} from '../../database/repositories/task-side.repositories';
import { Agent } from '../../entities/agent.entity';
import { Goal } from '../../entities/goal.entity';
import { Mission } from '../../entities/mission.entity';
import { Organization } from '../../entities/organization.entity';
import { OrganizationMember } from '../../entities/organization-member.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { TaskApprover } from '../../entities/task-approver.entity';
import { TaskAssignee } from '../../entities/task-assignee.entity';
import { TaskAttachment } from '../../entities/task-attachment.entity';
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

/** Ben's Task in the shop Work. Ana is in that Work, Paul only in the Organization. */
describe('the parts of a Task for people who do not own it', () => {
    const AGENT = randomUUID();
    let dataSource: DataSource;
    let tasks: TasksService;
    let ben: string;
    let ana: string;
    let paul: string;
    let zoe: string;
    let shop: Work;
    let launch: Task;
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
    const newTask = (slug: string, title: string, more: object = {}) =>
        save(Task, {
            ...scope,
            userId: ben,
            workId: shop.id,
            slug,
            title,
            createdByType: 'user',
            createdById: ben,
            visibility: 'organization',
            ...more,
        });
    const subtasksOf = (userId: string) => tasks.listSubtasks(userId, launch.id, scope);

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
        ben = await newUser('ben', tenant.id);
        ana = await newUser('ana', tenant.id);
        paul = await newUser('paul', tenant.id);
        zoe = await newUser('zoe');
        for (const userId of [ben, ana, paul]) {
            await save(OrganizationMember, {
                ...scope,
                userId,
                role: 'member',
                invitedById: null,
                invitationId: null,
                joinedAt: new Date(),
            });
        }
        shop = await save(Work, {
            ...scope,
            userId: ben,
            name: 'Shop',
            slug: 'shop',
            description: 'The shop',
        });
        await save(WorkMember, { workId: shop.id, userId: ana });

        launch = await newTask('T-1', 'Launch the shop');
        const child = { parentTaskId: launch.id };
        const prices = await newTask('T-2', 'Publish the prices', {
            ...child,
            status: TaskStatus.DONE,
        });
        await newTask('T-3', 'Raise for Paul', { ...child, visibility: 'private' });
        await save(TaskAssignee, { taskId: prices.id, assigneeType: 'agent', assigneeId: AGENT });
        await save(TaskAttachment, {
            taskId: launch.id,
            uploadId: randomUUID(),
            filename: 'brief.pdf',
            role: 'initial',
        });

        const dependencies: unknown[] = [];
        dependencies[0] = new TaskRepository(repo(Task));
        dependencies[1] = new TaskAssigneeRepository(repo(TaskAssignee));
        dependencies[3] = new TaskApproverRepository(repo(TaskApprover));
        dependencies[9] = new TaskAttachmentRepository(repo(TaskAttachment));
        dependencies[10] = { findById: async () => ({ name: 'Writer' }) };
        dependencies[13] = { findById: (id: string) => repo(Work).findOne({ where: { id } }) };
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

    it('lists the sub-tasks a colleague may read, and nothing about the other ones', async () => {
        const forAna = await subtasksOf(ana);

        expect(forAna.rows.map((row) => row.slug)).toEqual(['T-2']);
        expect({ total: forAna.total, doneCount: forAna.doneCount }).toEqual({
            total: 1,
            doneCount: 1,
        });
        expect(forAna.rows[0].agentAssigneeNames).toEqual({ [AGENT]: 'Writer' });
        expect(JSON.stringify(forAna)).not.toContain('Raise for Paul');
    });

    it('gives the owner every sub-task, as before', async () => {
        const forBen = await subtasksOf(ben);

        expect(forBen.rows.map((row) => row.slug).sort()).toEqual(['T-2', 'T-3']);
        expect(forBen.total).toBe(2);
        expect(forBen.rows[0]).not.toHaveProperty('agentAssigneeNames');
    });

    it('names the files to every reader and says who can open them', async () => {
        const seen: unknown[] = [];
        for (const reader of [ben, ana, paul]) {
            const files = await tasks.listAttachments(reader, launch.id, scope);
            seen.push(...files.map(({ filename, canOpen }) => ({ filename, canOpen })));
        }
        expect(seen).toEqual([
            { filename: 'brief.pdf', canOpen: undefined },
            { filename: 'brief.pdf', canOpen: true },
            { filename: 'brief.pdf', canOpen: false },
        ]);
    });

    it('shows a part of the Work to its owner and to the members of the Work only', async () => {
        for (const reader of [ben, ana]) {
            const task = await tasks.getReadableWithWork(reader, launch.id, scope);
            expect(task.id).toBe(launch.id);
        }
        await expect(tasks.getReadableWithWork(paul, launch.id, scope)).rejects.toMatchObject({
            status: 403,
            response: { code: 'TASK_PART_NEEDS_WORK' },
        });
    });

    it('refuses the cost of a Task without a Work to a reader who does not own it', async () => {
        const note = await newTask('T-4', 'Call the printer', { workId: null });

        await expect(tasks.getReadableWithWork(ben, note.id, scope)).resolves.toMatchObject({
            id: note.id,
        });
        await expect(tasks.getReadableWithWork(ana, note.id, scope)).rejects.toMatchObject({
            status: 403,
        });
    });

    it('answers a stranger, and a reader of a private Task, that there is no such Task', async () => {
        const reads = [
            () => subtasksOf(zoe),
            () => tasks.listAttachments(zoe, launch.id, scope),
            () => tasks.getReadableWithWork(zoe, launch.id, scope),
        ];
        for (const read of reads) await expect(read()).rejects.toMatchObject({ status: 404 });

        await repo(Task).update(launch.id, { visibility: 'private' });
        await expect(tasks.getReadableWithWork(ana, launch.id, scope)).rejects.toMatchObject({
            status: 404,
        });
    });

    it('keeps the ids a person may read', async () => {
        const secret = await repo(Task).findOneByOrFail({ slug: 'T-3' });
        const readable = await tasks.readableIds(ana, [launch.id, secret.id], scope);
        expect([...readable]).toEqual([launch.id]);
    });
});
