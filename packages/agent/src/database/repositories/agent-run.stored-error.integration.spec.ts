import { DataSource, type Repository } from 'typeorm';
import { agentTestDatabaseEngines } from '../__tests__/agent-database-engines.test-helpers';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { AgentRun, type AgentRunTriggerKind } from '../../entities/agent-run.entity';
import { User } from '../../entities/user.entity';
import { AgentRunRepository } from './agent-run.repository';

/**
 * A run's error text or summary can carry a NUL character, from a tool's raw
 * output or the model's answer. PostgreSQL refuses it in a text column, so the
 * write that ends the run failed every time, and the run read as running until
 * the stuck sweep. The repository stores the text without it, for Agent and
 * Task runs alike.
 */
describe.each(agentTestDatabaseEngines())(
    'AgentRunRepository error texts and summaries ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let rows: Repository<AgentRun>;
        let runs: AgentRunRepository;
        let agent: Agent;
        let userId: string;

        const ERROR_WITH_NUL = 'git apply failed:\u0000 patch does not apply';
        const STORED_ERROR = 'git apply failed: patch does not apply';

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            const user = await users.save(
                users.create({
                    username: 'error-text-owner',
                    email: 'error-text-owner@example.com',
                    password: 'x',
                } as Partial<User>),
            );
            userId = user.id;
            const agents = dataSource.getRepository(Agent);
            agent = await agents.save(
                agents.create({
                    userId,
                    scope: AgentScope.TENANT,
                    name: 'Release notes writer',
                    slug: 'release-notes-writer-error-text',
                    status: AgentStatus.ACTIVE,
                    permissions: {},
                } as Partial<Agent>),
            );
            rows = dataSource.getRepository(AgentRun);
            runs = new AgentRunRepository(rows);
        });

        afterAll(async () => {
            if (dataSource?.isInitialized) await dataSource.destroy();
        });

        async function queuedRun(triggerKind: AgentRunTriggerKind): Promise<string> {
            const run = await runs.createQueued({ agentId: agent.id, userId, triggerKind });
            return run.id;
        }

        async function storedError(runId: string): Promise<string | null | undefined> {
            const row = await rows.findOneByOrFail({ id: runId });
            expect(row.status).toBe('failed');
            return row.errorMessage;
        }

        it.each<AgentRunTriggerKind>(['heartbeat', 'task'])(
            'ends a %s run whose error carries a NUL character',
            async (triggerKind) => {
                const runId = await queuedRun(triggerKind);
                await runs.markStarted(runId, null);

                await runs.markFailed(runId, ERROR_WITH_NUL);

                await expect(storedError(runId)).resolves.toBe(STORED_ERROR);
            },
        );

        it('ends a run whose dispatch failed with such an error', async () => {
            const runId = await queuedRun('task');

            await runs.markDispatchFailed(runId, ERROR_WITH_NUL);

            await expect(storedError(runId)).resolves.toBe(STORED_ERROR);
        });

        it('ends runs the stuck sweep gives up on with such an error', async () => {
            const runId = await queuedRun('heartbeat');
            await runs.markStarted(runId, null);

            await runs.markStuckFailed([runId], ERROR_WITH_NUL);

            await expect(storedError(runId)).resolves.toBe(STORED_ERROR);
        });

        it.each<AgentRunTriggerKind>(['heartbeat', 'task'])(
            'completes a %s run whose summary carries a NUL character',
            async (triggerKind) => {
                const runId = await queuedRun(triggerKind);
                await runs.markStarted(runId, null);

                await runs.markCompleted(runId, 'Opened the pull request.\u0000 All checks pass.');

                const row = await rows.findOneByOrFail({ id: runId });
                expect(row.status).toBe('completed');
                expect(row.summary).toBe('Opened the pull request. All checks pass.');
            },
        );

        it('completes a run without a summary', async () => {
            const runId = await queuedRun('heartbeat');
            await runs.markStarted(runId, null);

            await runs.markCompleted(runId, null);

            const row = await rows.findOneByOrFail({ id: runId });
            expect(row.status).toBe('completed');
            expect(row.summary).toBeNull();
        });
    },
);
