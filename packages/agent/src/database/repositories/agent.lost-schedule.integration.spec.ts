import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { AgentHaltReason, Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { User } from '../../entities/user.entity';
import { AgentRepository } from './agent.repository';

/**
 * An active Agent with a schedule and no next heartbeat never ran again:
 * the due scan needs a slot. The sweep gives it one, one full interval from
 * now, and leaves every Agent that should not run on its own as it is.
 */
describe.each(agentTestDatabaseEngines())('lost heartbeat schedules ($name)', ({ options }) => {
    let dataSource: DataSource;
    let agents: Repository<Agent>;
    let repository: AgentRepository;
    let userId: string;
    let slugSeq = 0;

    const HOURLY = '0 * * * *';

    beforeAll(async () => {
        dataSource = new DataSource(options);
        await dataSource.initialize();
        const users = dataSource.getRepository(User);
        const user = await users.save(
            users.create({
                username: 'lost-schedule-owner',
                email: 'lost-schedule-owner@example.com',
                password: 'x',
            } as Partial<User>),
        );
        userId = user.id;
        agents = dataSource.getRepository(Agent);
        repository = new AgentRepository(agents);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await agents.createQueryBuilder().delete().from(Agent).execute();
    });

    async function agentWith(over: Partial<Agent> = {}): Promise<Agent> {
        slugSeq += 1;
        return agents.save(
            agents.create({
                userId,
                scope: AgentScope.TENANT,
                name: `Morning digest ${slugSeq}`,
                slug: `morning-digest-${slugSeq}`,
                status: AgentStatus.ACTIVE,
                permissions: {},
                heartbeatCadence: HOURLY,
                nextHeartbeatAt: null,
                ...over,
            } as Partial<Agent>),
        );
    }

    async function slotOf(agent: Agent): Promise<Date | null | undefined> {
        const row = await agents.findOneByOrFail({ id: agent.id });
        return row.nextHeartbeatAt;
    }

    it('lists an active, scheduled Agent with no next heartbeat', async () => {
        const lost = await agentWith();

        const listed = await repository.findScheduledWithoutSlot(25);

        expect(listed.map((agent) => agent.id)).toEqual([lost.id]);
    });

    it.each([
        ['on manual', { heartbeatCadence: 'manual' }],
        ['without a cadence', { heartbeatCadence: null }],
        ['paused', { status: AgentStatus.PAUSED }],
        ['archived', { status: AgentStatus.ARCHIVED }],
        ['in error', { status: AgentStatus.ERROR }],
        ['running', { status: AgentStatus.RUNNING }],
        ['a draft', { status: AgentStatus.DRAFT }],
        ['halted', { status: AgentStatus.PAUSED, haltReason: AgentHaltReason.USER }],
        ['active with a halt still recorded', { haltReason: AgentHaltReason.SCHEDULE }],
        ['with its heartbeat paused', { heartbeatPausedAt: new Date('2026-12-20T08:00:00.000Z') }],
        ['already scheduled', { nextHeartbeatAt: new Date('2026-12-23T09:00:00.000Z') }],
    ])('leaves an Agent %s alone', async (_label, over) => {
        const agent = await agentWith(over as Partial<Agent>);
        const before = await agents.findOneByOrFail({ id: agent.id });

        expect(await repository.findScheduledWithoutSlot(25)).toEqual([]);
        const slot = new Date('2026-12-23T10:00:00.000Z');
        await expect(repository.restoreLostSlot(agent.id, HOURLY, slot)).resolves.toBe(false);

        const after = await agents.findOneByOrFail({ id: agent.id });
        expect(after.status).toBe(before.status);
        expect(after.nextHeartbeatAt).toEqual(before.nextHeartbeatAt);
        expect(after.heartbeatPausedAt).toEqual(before.heartbeatPausedAt);
    });

    it('loses to a cadence saved after the Agent was listed', async () => {
        const agent = await agentWith();
        await agents.update(agent.id, { heartbeatCadence: '0 9 * * *' });

        const slot = new Date('2026-12-23T10:00:00.000Z');
        await expect(repository.restoreLostSlot(agent.id, HOURLY, slot)).resolves.toBe(false);
        await expect(slotOf(agent)).resolves.toBeNull();
    });

    it('gives one slot when two sweeps restore the same Agent at the same moment', async () => {
        const agent = await agentWith();
        const slot = new Date('2026-12-23T10:00:00.000Z');

        const results = await Promise.all([
            repository.restoreLostSlot(agent.id, HOURLY, slot),
            repository.restoreLostSlot(agent.id, HOURLY, slot),
        ]);

        expect(results.filter(Boolean)).toHaveLength(1);
        await expect(slotOf(agent)).resolves.toEqual(slot);
    });
});
