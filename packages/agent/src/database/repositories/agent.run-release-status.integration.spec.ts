import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { User } from '../../entities/user.entity';
import { AgentRepository } from './agent.repository';

/**
 * A person archives an Agent, or a halt pauses it, while its heartbeat runs.
 * When the run ends, its release still records how the run went, and leaves
 * the status the person chose: before, every release wrote `active`, so the
 * archived Agent woke up again at its next slot.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentRepository run releases keep a status set during the run ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agents: Repository<Agent>;
        let repository: AgentRepository;
        let userId: string;
        let slugSeq = 0;

        const DUE_AT = new Date('2026-12-21T09:00:00.000Z');
        const NEXT_SLOT = new Date('2026-12-21T10:00:00.000Z');
        const STUCK_SINCE = new Date('2026-12-21T07:00:00.000Z');
        const STUCK_CUTOFF = new Date('2026-12-21T08:30:00.000Z');

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'archived-agent-owner',
                    email: 'archived-agent-owner@example.com',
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

        async function scheduledAgent(over: Partial<Agent> = {}): Promise<Agent> {
            slugSeq += 1;
            return agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: `Changelog writer ${slugSeq}`,
                    slug: `changelog-writer-${slugSeq}`,
                    status: AgentStatus.ACTIVE,
                    permissions: {},
                    heartbeatCadence: '0 * * * *',
                    nextHeartbeatAt: DUE_AT,
                    errorCount: 0,
                    pauseAfterFailures: 3,
                    ...over,
                } as Partial<Agent>),
            );
        }

        async function claim(agent: Agent): Promise<void> {
            await expect(repository.tryClaimForRun(agent.id)).resolves.toEqual(DUE_AT);
        }

        async function reload(agent: Agent): Promise<Agent> {
            return agents.findOneByOrFail({ id: agent.id });
        }

        describe('releaseAfterRun', () => {
            it('keeps an Agent archived during its run archived, and records the run', async () => {
                const agent = await scheduledAgent({ errorCount: 1 });
                await claim(agent);
                await repository.archiveById(agent.id);

                await repository.releaseAfterRun(agent.id, NEXT_SLOT, 'completed');

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ARCHIVED);
                expect(row.lastRunStatus).toBe('completed');
                expect(row.errorCount).toBe(0);
            });

            it('keeps an Agent a halt paused during its run paused', async () => {
                const agent = await scheduledAgent();
                await claim(agent);
                await expect(
                    repository.transitionStatus(agent.id, AgentStatus.RUNNING, AgentStatus.PAUSED),
                ).resolves.toBe(true);

                await repository.releaseAfterRun(agent.id, NEXT_SLOT, 'completed');

                expect((await reload(agent)).status).toBe(AgentStatus.PAUSED);
            });

            it('still puts an Agent nobody touched back to active with its next slot', async () => {
                const agent = await scheduledAgent({ errorCount: 2 });
                await claim(agent);

                await repository.releaseAfterRun(agent.id, NEXT_SLOT, 'completed');

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ACTIVE);
                expect(row.nextHeartbeatAt?.toISOString()).toBe(NEXT_SLOT.toISOString());
                expect(row.errorCount).toBe(0);
            });
        });

        describe('incrementErrorCount', () => {
            it('keeps an Agent archived during a failed run archived, and counts the failure', async () => {
                const agent = await scheduledAgent();
                await claim(agent);
                await repository.archiveById(agent.id);

                await expect(repository.incrementErrorCount(agent.id, NEXT_SLOT)).resolves.toEqual({
                    paused: false,
                });

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ARCHIVED);
                expect(row.errorCount).toBe(1);
                expect(row.lastRunStatus).toBe('failed');
            });

            it('does not report a stop for an Agent archived during the failure that reached the limit', async () => {
                const agent = await scheduledAgent({ errorCount: 2 });
                await claim(agent);
                await repository.archiveById(agent.id);

                await expect(repository.incrementErrorCount(agent.id, NEXT_SLOT)).resolves.toEqual({
                    paused: false,
                });

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ARCHIVED);
                expect(row.errorCount).toBe(3);
                expect(row.nextHeartbeatAt).toBeNull();
            });

            it('still stops an Agent nobody touched once the failures reach the limit', async () => {
                const agent = await scheduledAgent({ errorCount: 2 });
                await claim(agent);

                await expect(repository.incrementErrorCount(agent.id, NEXT_SLOT)).resolves.toEqual({
                    paused: true,
                });

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ERROR);
                expect(row.nextHeartbeatAt).toBeNull();
            });

            it('still puts an Agent nobody touched back to active below the limit', async () => {
                const agent = await scheduledAgent();
                await claim(agent);

                await expect(repository.incrementErrorCount(agent.id, NEXT_SLOT)).resolves.toEqual({
                    paused: false,
                });

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ACTIVE);
                expect(row.nextHeartbeatAt?.toISOString()).toBe(NEXT_SLOT.toISOString());
            });
        });

        describe('releaseAfterManualRunFailure', () => {
            async function manualClaim(
                agent: Agent,
            ): Promise<{ priorNextHeartbeatAt: Date | null; priorStatus: AgentStatus }> {
                const prior = await repository.tryClaimForManualRun(agent.id);
                if (!prior) {
                    throw new Error(`"Run now" could not claim Agent ${agent.id}`);
                }
                return prior;
            }

            it('keeps an Agent archived after its "Run now" was claimed archived', async () => {
                const agent = await scheduledAgent();
                const prior = await manualClaim(agent);
                await repository.archiveById(agent.id);

                await repository.releaseAfterManualRunFailure(agent.id, prior, 'dispatch-failed');

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ARCHIVED);
                expect(row.lastRunStatus).toBe('dispatch-failed');
            });

            it('still gives an Agent nobody touched its prior status and slot back', async () => {
                const agent = await scheduledAgent({ status: AgentStatus.ERROR, errorCount: 3 });
                const prior = await manualClaim(agent);

                await repository.releaseAfterManualRunFailure(agent.id, prior, 'dispatch-failed');

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ERROR);
                expect(row.nextHeartbeatAt?.toISOString()).toBe(DUE_AT.toISOString());
            });
        });

        describe('recoverStuckRun', () => {
            async function stuckAgent(over: Partial<Agent> = {}): Promise<Agent> {
                return scheduledAgent({
                    status: AgentStatus.RUNNING,
                    lastRunAt: STUCK_SINCE,
                    nextHeartbeatAt: null,
                    ...over,
                });
            }

            it('puts an Agent still stuck back to active with its next slot', async () => {
                const agent = await stuckAgent();

                await expect(
                    repository.recoverStuckRun(agent.id, STUCK_CUTOFF, NEXT_SLOT),
                ).resolves.toBe(true);

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ACTIVE);
                expect(row.nextHeartbeatAt?.toISOString()).toBe(NEXT_SLOT.toISOString());
                expect(row.lastRunStatus).toBe('recovered-stuck');
            });

            it('leaves an Agent archived since it was found stuck as it is', async () => {
                const agent = await stuckAgent();
                await repository.archiveById(agent.id);

                await expect(
                    repository.recoverStuckRun(agent.id, STUCK_CUTOFF, NEXT_SLOT),
                ).resolves.toBe(false);

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.ARCHIVED);
                expect(row.nextHeartbeatAt).toBeNull();
            });

            it('leaves an Agent claimed again since it was found stuck to its new run', async () => {
                const freshClaim = new Date('2026-12-21T09:00:05.000Z');
                const agent = await stuckAgent({ lastRunAt: freshClaim });

                await expect(
                    repository.recoverStuckRun(agent.id, STUCK_CUTOFF, NEXT_SLOT),
                ).resolves.toBe(false);

                const row = await reload(agent);
                expect(row.status).toBe(AgentStatus.RUNNING);
                expect(row.lastRunStatus).not.toBe('recovered-stuck');
            });
        });
    },
);
