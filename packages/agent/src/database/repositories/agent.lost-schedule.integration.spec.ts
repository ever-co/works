import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { AgentHaltReason, Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { User } from '../../entities/user.entity';
import { AgentHaltService } from '../../agents/agent-halt.service';
import { AgentScheduleDispatcherService } from '../../agents/agent-schedule-dispatcher.service';
import { computeNextHeartbeat } from '../../agents/heartbeat-cron';
import { AgentRepository } from './agent.repository';
import type { AgentRunRepository } from './agent-run.repository';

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
    const NEVER = '0 0 30 2 *';
    const FIRST_ID = '00000000-0000-4000-8000-00000000000a';
    const SECOND_ID = '00000000-0000-4000-8000-00000000000b';
    const LAST_ID = '00000000-0000-4000-8000-00000000000c';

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

    function secondSlotAfter(now: Date): Date {
        const first = computeNextHeartbeat(HOURLY, now);
        const second = first ? computeNextHeartbeat(HOURLY, first) : null;
        if (!second) throw new Error('hourly cadence has no second slot');
        return second;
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

    describe('through the dispatcher sweep', () => {
        function dispatcher(): AgentScheduleDispatcherService {
            return new AgentScheduleDispatcherService(
                repository,
                {} as AgentRunRepository,
                undefined,
                new AgentHaltService(repository),
            );
        }

        it('gives the Agent its slot one full interval from now, never the next one', async () => {
            const agent = await agentWith();
            const before = new Date();

            await dispatcher().dispatchDue(null);

            const slot = await slotOf(agent);
            const after = new Date();
            expect(slot).toBeInstanceOf(Date);
            const earliest = secondSlotAfter(before).getTime();
            const latest = secondSlotAfter(after).getTime();
            expect((slot as Date).getTime()).toBeGreaterThanOrEqual(earliest);
            expect((slot as Date).getTime()).toBeLessThanOrEqual(latest);
            expect((slot as Date).getTime() - after.getTime()).toBeGreaterThan(
                60 * 60_000 - 60_000,
            );
        });

        it('gives one slot when two sweeps run at the same moment', async () => {
            const agent = await agentWith();

            await Promise.all([dispatcher().dispatchDue(null), dispatcher().dispatchDue(null)]);

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.nextHeartbeatAt).toBeInstanceOf(Date);
            expect(row.status).toBe(AgentStatus.ACTIVE);
        });

        it('pauses an Agent whose schedule has no upcoming time, with that reason', async () => {
            const agent = await agentWith({ heartbeatCadence: NEVER });

            await dispatcher().dispatchDue(null);

            const row = await agents.findOneByOrFail({ id: agent.id });
            expect(row.status).toBe(AgentStatus.PAUSED);
            expect(row.haltReason).toBe(AgentHaltReason.SCHEDULE);
            expect(row.nextHeartbeatAt).toBeNull();
            await expect(repository.findScheduledWithoutSlot(25)).resolves.toEqual([]);
        });

        it('still gives a slot to an Agent listed after ones whose schedule never comes', async () => {
            const first = await agentWith({ id: FIRST_ID, heartbeatCadence: NEVER });
            const second = await agentWith({ id: SECOND_ID, heartbeatCadence: NEVER });
            const healthy = await agentWith({ id: LAST_ID });

            await dispatcher().dispatchDue(null, 2);
            await dispatcher().dispatchDue(null, 2);

            await expect(slotOf(healthy)).resolves.toBeInstanceOf(Date);
            for (const lost of [first, second]) {
                const row = await agents.findOneByOrFail({ id: lost.id });
                expect(row.status).toBe(AgentStatus.PAUSED);
            }
        });
    });
});
