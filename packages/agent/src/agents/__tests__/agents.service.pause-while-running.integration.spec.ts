import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../../database/__tests__/agent-database-engines.test-helpers';
import type { AgentBudgetRepository } from '../../database/repositories/agent-budget.repository';
import type { AgentMembershipRepository } from '../../database/repositories/agent-membership.repository';
import { AgentRunRepository } from '../../database/repositories/agent-run.repository';
import { AgentRepository } from '../../database/repositories/agent.repository';
import { AgentRun, type AgentRunTriggerKind } from '../../entities/agent-run.entity';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { User } from '../../entities/user.entity';
import { AgentsService } from '../agents.service';

const ONE_MINUTE_MS = 60_000;

/**
 * An Agent is paused while its run works. The run finishes and the Agent stays
 * paused; resumed before that, the Agent goes back to `running`, because as
 * `active` its next slot or "Run now" started a second run beside the first.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentsService pause and resume during a run ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let agents: Repository<Agent>;
        let runs: Repository<AgentRun>;
        let repository: AgentRepository;
        let runRepository: AgentRunRepository;
        let service: AgentsService;
        let userId: string;
        let slugSeq = 0;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'paused-agent-owner',
                    email: 'paused-agent-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
            agents = dataSource.getRepository(Agent);
            runs = dataSource.getRepository(AgentRun);
            repository = new AgentRepository(agents);
            runRepository = new AgentRunRepository(runs);
            service = new AgentsService(
                repository,
                {} as AgentMembershipRepository,
                {} as AgentBudgetRepository,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                runs,
            );
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function dueAgent(): Promise<Agent> {
            slugSeq += 1;
            return agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: `Changelog writer ${slugSeq}`,
                    slug: `paused-changelog-writer-${slugSeq}`,
                    status: AgentStatus.ACTIVE,
                    permissions: {},
                    heartbeatCadence: '*/5 * * * *',
                    nextHeartbeatAt: new Date(Date.now() - ONE_MINUTE_MS),
                    errorCount: 0,
                    pauseAfterFailures: 3,
                } as Partial<Agent>),
            );
        }

        async function startRun(agent: Agent, triggerKind: AgentRunTriggerKind): Promise<string> {
            const run = await runRepository.createQueued({
                agentId: agent.id,
                userId,
                triggerKind,
            });
            await runRepository.markStarted(run.id, null);
            return run.id;
        }

        async function startHeartbeat(agent: Agent): Promise<string> {
            await expect(repository.tryClaimForRun(agent.id)).resolves.not.toBeNull();
            return startRun(agent, 'heartbeat');
        }

        async function finishHeartbeat(agent: Agent, runId: string, nextSlot: Date): Promise<void> {
            await runRepository.markCompleted(runId, 'done');
            await repository.releaseAfterRun(agent.id, nextSlot, 'completed');
        }

        async function makeDue(agent: Agent): Promise<void> {
            await agents.update(agent.id, {
                nextHeartbeatAt: new Date(Date.now() - ONE_MINUTE_MS),
            });
        }

        async function statusOf(agent: Agent): Promise<AgentStatus> {
            const row = await agents.findOneByOrFail({ id: agent.id });
            return row.status;
        }

        function inFiveMinutes(): Date {
            return new Date(Date.now() + 5 * ONE_MINUTE_MS);
        }

        async function expectNoSecondRun(agent: Agent): Promise<void> {
            await makeDue(agent);
            const due = await repository.findDueForHeartbeat(100);
            expect(due.map((row) => row.id)).not.toContain(agent.id);
            await expect(repository.tryClaimForRun(agent.id)).resolves.toBeNull();
            await expect(repository.tryClaimForManualRun(agent.id)).resolves.toBeNull();
        }

        it('pauses a running Agent, lets its run finish and keeps it paused', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);

            const paused = await service.pause(userId, agent.id);

            expect(paused.status).toBe(AgentStatus.PAUSED);
            const run = await runs.findOneByOrFail({ id: runId });
            expect(run.status).toBe('running');
            await finishHeartbeat(agent, runId, inFiveMinutes());
            await expect(statusOf(agent)).resolves.toBe(AgentStatus.PAUSED);
            await expectNoSecondRun(agent);
        });

        it('keeps a running Agent paused when its run fails', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);
            await service.pause(userId, agent.id);

            await repository.incrementErrorCount(agent.id, inFiveMinutes());
            await runRepository.markFailed(runId, 'the model did not answer');

            await expect(statusOf(agent)).resolves.toBe(AgentStatus.PAUSED);
        });

        it('gives the Agent back to its schedule when it is resumed while its failed run is closed', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);
            await service.pause(userId, agent.id);

            // The worker's order on a failed run: the run ends, then the failure counts.
            await runRepository.markFailed(runId, 'the model did not answer');
            const resumed = await service.resume(userId, agent.id);
            await repository.incrementErrorCount(agent.id, inFiveMinutes());

            expect(resumed.status).toBe(AgentStatus.ACTIVE);
            await expect(statusOf(agent)).resolves.toBe(AgentStatus.ACTIVE);
        });

        it('pauses again an Agent that was resumed to its run', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);
            await service.pause(userId, agent.id);
            await service.resume(userId, agent.id);

            const pausedAgain = await service.pause(userId, agent.id);

            expect(pausedAgain.status).toBe(AgentStatus.PAUSED);
            await finishHeartbeat(agent, runId, inFiveMinutes());
            await expect(statusOf(agent)).resolves.toBe(AgentStatus.PAUSED);
        });

        it('gives the Agent back to the heartbeat that still works, so no second run starts', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);
            await service.pause(userId, agent.id);

            const resumed = await service.resume(userId, agent.id);

            expect(resumed.status).toBe(AgentStatus.RUNNING);
            await expectNoSecondRun(agent);
            await finishHeartbeat(agent, runId, inFiveMinutes());
            await expect(statusOf(agent)).resolves.toBe(AgentStatus.ACTIVE);
        });

        it('gives the Agent back to a "Run now" that still works', async () => {
            const agent = await dueAgent();
            await expect(repository.tryClaimForManualRun(agent.id)).resolves.not.toBeNull();
            await startRun(agent, 'manual');
            await service.pause(userId, agent.id);

            const resumed = await service.resume(userId, agent.id);

            expect(resumed.status).toBe(AgentStatus.RUNNING);
            await expectNoSecondRun(agent);
        });

        it('resumes to active once the run has ended', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);
            await service.pause(userId, agent.id);
            await finishHeartbeat(agent, runId, inFiveMinutes());

            const resumed = await service.resume(userId, agent.id);

            expect(resumed.status).toBe(AgentStatus.ACTIVE);
            expect(resumed.nextHeartbeatAt).not.toBeNull();
        });

        it('resumes to active when the run ends while the resume is being written', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);
            await service.pause(userId, agent.id);
            const writeStatus = repository.transitionStatus.bind(repository);
            jest.spyOn(repository, 'transitionStatus').mockImplementationOnce(
                async (agentId, from, to) => {
                    await finishHeartbeat(agent, runId, inFiveMinutes());
                    return writeStatus(agentId, from, to);
                },
            );

            const resumed = await service.resume(userId, agent.id);

            expect(resumed.status).toBe(AgentStatus.ACTIVE);
            expect(resumed.nextHeartbeatAt).not.toBeNull();
        });

        it('resumes to active beside a Task run, which never holds the Agent', async () => {
            const agent = await dueAgent();
            const runId = await startHeartbeat(agent);
            await service.pause(userId, agent.id);
            await finishHeartbeat(agent, runId, inFiveMinutes());
            await startRun(agent, 'task');

            const resumed = await service.resume(userId, agent.id);

            expect(resumed.status).toBe(AgentStatus.ACTIVE);
        });

        it('resumes to active after a later run ended, whatever a lost run left behind', async () => {
            const agent = await dueAgent();
            const lostRunId = await startHeartbeat(agent);
            await agents.update(agent.id, { status: AgentStatus.ACTIVE });
            await makeDue(agent);
            const laterRunId = await startHeartbeat(agent);
            await finishHeartbeat(agent, laterRunId, inFiveMinutes());
            await service.pause(userId, agent.id);

            const resumed = await service.resume(userId, agent.id);

            const lostRun = await runs.findOneByOrFail({ id: lostRunId });
            expect(lostRun.status).toBe('running');
            expect(resumed.status).toBe(AgentStatus.ACTIVE);
            await makeDue(agent);
            await expect(repository.tryClaimForRun(agent.id)).resolves.not.toBeNull();
        });

        it('gives the Agent back to the later run that still works beside a lost one', async () => {
            const agent = await dueAgent();
            await startHeartbeat(agent);
            await agents.update(agent.id, { status: AgentStatus.ACTIVE });
            await makeDue(agent);
            await startHeartbeat(agent);
            await service.pause(userId, agent.id);

            const resumed = await service.resume(userId, agent.id);

            expect(resumed.status).toBe(AgentStatus.RUNNING);
        });

        it('resumes to active when the run is older than the stuck timeout, its worker being gone', async () => {
            const agent = await dueAgent();
            await startHeartbeat(agent);
            await service.pause(userId, agent.id);
            await agents.update(agent.id, {
                lastRunAt: new Date(Date.now() - 24 * 60 * ONE_MINUTE_MS),
            });

            const resumed = await service.resume(userId, agent.id);

            expect(resumed.status).toBe(AgentStatus.ACTIVE);
        });

        it('answers a second pause with the paused Agent and changes nothing', async () => {
            const agent = await dueAgent();
            const first = await service.pause(userId, agent.id);
            const before = await agents.findOneByOrFail({ id: agent.id });

            const second = await service.pause(userId, agent.id);

            expect(first.alreadyPaused).toBeUndefined();
            expect(second.status).toBe(AgentStatus.PAUSED);
            expect(second.alreadyPaused).toBe(true);
            const after = await agents.findOneByOrFail({ id: agent.id });
            expect(after.updatedAt).toEqual(before.updatedAt);
            expect(after.nextHeartbeatAt).toEqual(before.nextHeartbeatAt);
        });

        it('answers as a pause when another pause lands between its read and its write', async () => {
            const agent = await dueAgent();
            const writeStatus = repository.transitionStatus.bind(repository);
            jest.spyOn(repository, 'transitionStatus').mockImplementationOnce(
                async (id, from, to) => {
                    await agents.update(agent.id, { status: AgentStatus.PAUSED });
                    return writeStatus(id, from, to);
                },
            );

            const paused = await service.pause(userId, agent.id);

            expect(paused.status).toBe(AgentStatus.PAUSED);
            expect(paused.alreadyPaused).toBe(true);
        });

        it('still refuses to pause a draft Agent', async () => {
            const agent = await dueAgent();
            await agents.update(agent.id, { status: AgentStatus.DRAFT });

            await expect(service.pause(userId, agent.id)).rejects.toThrow(
                'Cannot transition Agent from draft to paused.',
            );
        });
    },
);
