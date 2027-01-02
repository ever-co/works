import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { SkillBinding } from '../../entities/skill-binding.entity';
import { Skill } from '../../entities/skill.entity';
import { Task, TaskStatus } from '../../entities/task.entity';
import { User } from '../../entities/user.entity';
import { SkillBindingRepository } from './skill-binding.repository';
import { TaskRepository } from './task.repository';

const LABEL = 'skill-repair:11111111-1111-4111-8111-111111111111';

describe.each(agentTestDatabaseEngines())('the rows of a Skill repair ($name)', ({ options }) => {
    let dataSource: DataSource;
    let ownerId: string;
    let otherId: string;

    async function addUser(name: string): Promise<string> {
        const users = dataSource.getRepository(User);
        const user = users.create({
            username: name,
            email: `${name}@example.com`,
            password: 'x',
        } as Partial<User>);
        return (await users.save(user)).id;
    }

    async function addTask(userId: string, slug: string, over: Partial<Task>): Promise<void> {
        const tasks = dataSource.getRepository(Task);
        const task = tasks.create({
            userId,
            slug,
            title: slug,
            status: TaskStatus.TODO,
            createdByType: 'user',
            createdById: userId,
            ...over,
        } as Partial<Task>);
        await tasks.save(task);
    }

    beforeAll(async () => {
        dataSource = new DataSource(options);
        await dataSource.initialize();
        ownerId = await addUser('repair-owner');
        otherId = await addUser('repair-other');
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('finds only the unfinished Tasks of the person with the label', async () => {
        await addTask(ownerId, 'T-1', { labels: ['urgent', LABEL] });
        await addTask(ownerId, 'T-2', { labels: [LABEL], status: TaskStatus.DONE });
        await addTask(ownerId, 'T-3', { labels: ['urgent'] });
        await addTask(ownerId, 'T-4', { labels: null });
        await addTask(otherId, 'T-1', { labels: [LABEL] });
        const tasks = new TaskRepository(dataSource.getRepository(Task));

        const byPrefix = await tasks.findOpenByLabelPrefix(ownerId, 'skill-repair:');
        const byLabel = await tasks.findOpenByLabelPrefix(ownerId, LABEL);

        expect(byPrefix.map((task) => task.slug)).toEqual(['T-1']);
        expect(byLabel.map((task) => task.slug)).toEqual(['T-1']);
    });

    it('unmutes only the muted bindings of the Skill', async () => {
        const skills = dataSource.getRepository(Skill);
        const skill = await skills.save(
            skills.create({
                userId: ownerId,
                ownerType: 'tenant',
                ownerId,
                slug: 'weekly-report',
                title: 'Weekly report',
                description: 'The report of the week',
                instructionsMd: 'Write it.',
                frontmatter: { name: 'weekly-report', description: 'The report of the week' },
                contentHash: 'a'.repeat(64),
            } as Partial<Skill>),
        );
        const rows = dataSource.getRepository(SkillBinding);
        const bindings = new SkillBindingRepository(rows);
        await bindings.create({
            skillId: skill.id,
            userId: ownerId,
            targetType: 'tenant',
            targetId: null,
            injectIntoAgent: false,
        });
        await bindings.create({
            skillId: skill.id,
            userId: ownerId,
            targetType: 'agent',
            targetId: '22222222-2222-4222-8222-222222222222',
            injectIntoAgent: true,
        });

        expect(await bindings.unmuteBySkillAndUser(skill.id, otherId)).toBe(0);
        expect(await bindings.unmuteBySkillAndUser(skill.id, ownerId)).toBe(1);
        const stored = await rows.findBy({ skillId: skill.id });
        expect(stored.every((binding) => binding.injectIntoAgent)).toBe(true);
    });
});
