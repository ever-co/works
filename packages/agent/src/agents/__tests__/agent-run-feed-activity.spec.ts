import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, type Repository } from 'typeorm';
import { ActivityLogService } from '../../activity-log/activity-log.service';
import { ENTITIES } from '../../database/_entities-inventory';
import { AGENT_RUN_STARTED_EVENT } from '../../database/agent-run-started.event';
import { AGENT_RUN_TERMINAL_EVENT } from '../../database/agent-run-terminal.event';
import { ActivityLogRepository } from '../../database/repositories/activity-log.repository';
import { AgentRunRepository } from '../../database/repositories/agent-run.repository';
import { AgentRepository } from '../../database/repositories/agent.repository';
import { ActivityLog } from '../../entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '../../entities/activity-log.types';
import { AgentRun } from '../../entities/agent-run.entity';
import { AgentRunActivityListener } from '../agent-run-activity.listener';
import { AgentRunService } from '../agent-run.service';
import { PromptAssemblerService } from '../prompt-assembler.service';
import {
    Agent,
    AgentAvatarMode,
    AgentIdleBehavior,
    AgentScope,
    AgentStatus,
} from '../../entities/agent.entity';

const USER = '11111111-1111-4111-8111-111111111111';
const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TASK = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TENANT = '33333333-3333-4333-8333-333333333333';
const ORG = '44444444-4444-4444-8444-444444444444';

/** AW-04 FR-53..56: the activity list shows when a run starts and how it ends. */
function makeAgent(over: Partial<Agent> = {}): Agent {
    return {
        id: AGENT,
        userId: USER,
        tenantId: TENANT,
        organizationId: ORG,
        scope: AgentScope.TENANT,
        missionId: null,
        ideaId: null,
        workId: null,
        name: 'Billing',
        slug: 'billing',
        title: null,
        capabilities: null,
        aiProviderId: null,
        modelId: 'gpt-4o-mini',
        maxSkillContextTokens: 4000,
        memoryRecallEnabled: true,
        status: AgentStatus.ACTIVE,
        permissions: {
            canCreateAgents: false,
            canAssignTasks: false,
            canEditSkills: false,
            canEditAgentFiles: false,
            canSpend: false,
            canCommitToRepo: false,
            canOpenPullRequests: false,
            canCallExternalTools: false,
        },
        targets: null,
        heartbeatCadence: null,
        idleBehavior: AgentIdleBehavior.PROPOSE,
        nextHeartbeatAt: null,
        lastRunAt: null,
        lastRunStatus: null,
        errorCount: 0,
        pauseAfterFailures: 3,
        avatarMode: AgentAvatarMode.INITIALS,
        avatarIcon: null,
        avatarImageUploadId: null,
        soulMd: '# Who I am\nThe boss.',
        agentsMd: null,
        heartbeatMd: null,
        toolsMd: null,
        agentYml: null,
        contentHash: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...over,
    } as Agent;
}

describe('activity of a run', () => {
    let dataSource: DataSource;
    let table: Repository<ActivityLog>;
    let runTable: Repository<AgentRun>;
    let activityLog: ActivityLogService;
    let runs: AgentRunRepository;
    let agents: AgentRepository;
    let dispatch: jest.Mock;
    let track: jest.Mock;

    const answer = {
        text: 'Done',
        toolCalls: [],
        finishReason: 'stop',
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        model: 'gpt-4o-mini',
    };

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        table = dataSource.getRepository(ActivityLog);
        runTable = dataSource.getRepository(AgentRun);
        agents = new AgentRepository(dataSource.getRepository(Agent));
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await table.clear();
        await runTable.clear();
        await dataSource.getRepository(Agent).clear();
        await dataSource.getRepository(Agent).save(makeAgent());
        track = jest.fn().mockResolvedValue(undefined);
        activityLog = new ActivityLogService(
            new ActivityLogRepository(table),
            {} as never,
            {} as never,
            { track },
        );
        const events = new EventEmitter2();
        runs = new AgentRunRepository(runTable, undefined, events);
        const listener = new AgentRunActivityListener(runs, agents, activityLog);
        events.on(AGENT_RUN_STARTED_EVENT, (event) => listener.handleRunStarted(event));
        events.on(AGENT_RUN_TERMINAL_EVENT, (event) => listener.handleRunTerminal(event));
        dispatch = jest.fn().mockResolvedValue(answer);
    });

    afterEach(() => jest.restoreAllMocks());

    function makeService(): AgentRunService {
        return new AgentRunService(
            agents,
            runs,
            { append: jest.fn().mockResolvedValue(undefined) } as any,
            { findByAgentId: jest.fn().mockResolvedValue(null) } as any,
            new PromptAssemblerService(),
            { resolveActive: jest.fn().mockResolvedValue([]) } as any,
            activityLog,
            { postReply: jest.fn().mockResolvedValue({ messageId: 'm1' }) } as any,
            { finishTask: jest.fn().mockResolvedValue({ status: 'done' }) } as any,
            { resolveAllowedTools: jest.fn().mockReturnValue([]) } as any,
            { dispatch } as any,
        );
    }

    function seedRun(over: Partial<AgentRun> = {}): Promise<AgentRun> {
        const row = {
            agentId: AGENT,
            userId: USER,
            taskId: TASK,
            triggerKind: 'task' as const,
            status: 'queued' as const,
            ...over,
        };
        return runTable.save(runTable.create(row));
    }

    /** What a job in the cloud does with its run. */
    async function runInTheCloud(
        run: AgentRun,
        kind: 'task' | 'chat' | 'heartbeat' = 'task',
        service = makeService(),
    ) {
        await runs.markStarted(run.id, null);
        return service.execute({
            runId: run.id,
            agentId: AGENT,
            userId: USER,
            immediateInput: 'Write the invoice',
            kind,
            taskId: run.taskId ?? undefined,
        });
    }

    const entries = () => table.find({ order: { createdAt: 'ASC', actionType: 'DESC' } });
    const types = async () => (await entries()).map((row) => row.actionType).sort();
    const typesOf = (...expected: ActivityActionType[]) => [...expected].sort();
    const endOf = (run: AgentRun) =>
        table.findOneOrFail({ where: { ingestEventId: `run:${run.id}:ended` } });

    it.each([
        ['task', 'task' as const],
        ['chat', 'chat' as const],
        ['conversation', 'chat' as const],
        ['manual', 'heartbeat' as const],
        ['event', 'heartbeat' as const],
    ] as const)(
        'writes one entry at the start and one at the end of a %s run',
        async (triggerKind, kind) => {
            const run = await seedRun({ triggerKind });

            await runInTheCloud(run, kind);

            expect(await types()).toEqual(
                typesOf(
                    ActivityActionType.AGENT_RUN_STARTED,
                    ActivityActionType.AGENT_RUN_COMPLETED,
                ),
            );
            expect((await endOf(run)).details).toMatchObject({
                runId: run.id,
                taskId: TASK,
                triggerKind,
            });
        },
    );

    it('names the Agent and puts the entry in its own Organization', async () => {
        await runInTheCloud(await seedRun());

        for (const row of await entries()) {
            expect(row).toMatchObject({
                userId: USER,
                tenantId: TENANT,
                organizationId: ORG,
                actorKind: 'agent',
                actorAgentId: AGENT,
                actorLabel: 'Billing',
                status: ActivityStatus.COMPLETED,
            });
        }
    });

    it('says that a run failed, and why', async () => {
        const run = await seedRun();
        dispatch.mockRejectedValue(new Error('the model did not answer'));

        await runInTheCloud(run);

        const end = await endOf(run);
        expect(end.actionType).toBe(ActivityActionType.AGENT_RUN_FAILED);
        expect(end.status).toBe(ActivityStatus.FAILED);
        expect(end.details?.errorMessage).toContain('the model did not answer');
    });

    it('writes nothing more when the same run executes again', async () => {
        const run = await seedRun();
        const service = makeService();
        await runInTheCloud(run, 'task', service);
        dispatch.mockRejectedValue(new Error('the second round failed'));
        await runInTheCloud(run, 'task', service);

        expect(await types()).toEqual(
            typesOf(ActivityActionType.AGENT_RUN_STARTED, ActivityActionType.AGENT_RUN_COMPLETED),
        );
    });

    it('keeps the entry a scheduled run always had, and only that one', async () => {
        const run = await seedRun({ triggerKind: 'heartbeat', taskId: null });

        await runInTheCloud(run, 'heartbeat');

        const [entry, ...others] = await entries();
        expect(others).toEqual([]);
        expect(entry).toMatchObject({
            actionType: ActivityActionType.AGENT_HEARTBEAT_COMPLETED,
            tenantId: TENANT,
            organizationId: ORG,
            details: { runId: run.id, resourceType: 'agent', resourceId: AGENT },
        });
    });

    it('says that a run was cancelled, also when the person did it during the last answer', async () => {
        const run = await seedRun();
        dispatch.mockImplementation(async () => {
            await runs.cancel(run.id, USER);
            return answer;
        });

        await runInTheCloud(run);

        expect(await types()).toEqual(
            typesOf(ActivityActionType.AGENT_RUN_STARTED, ActivityActionType.AGENT_RUN_CANCELLED),
        );
    });

    it.each([
        ['task' as const, ActivityActionType.AGENT_RUN_FAILED],
        ['heartbeat' as const, ActivityActionType.AGENT_HEARTBEAT_FAILED],
    ])(
        'says that a %s run failed when it was stopped before its last answer came',
        async (kind, actionType) => {
            const run = await seedRun({ triggerKind: kind });
            dispatch.mockImplementation(async () => {
                await runs.failAtTimeLimit(run.id, 60);
                return answer;
            });

            await runInTheCloud(run, kind);

            expect(await endOf(run)).toMatchObject({
                actionType,
                status: ActivityStatus.FAILED,
                details: {
                    errorMessage: 'The run reached its time limit of 60 seconds and was stopped.',
                },
            });
        },
    );

    it('has both entries for a run on a computer of the person', async () => {
        const run = await seedRun({ runnerKind: 'fleet-node:claude-code' });

        await runs.markStarted(run.id, 'job-1');
        await runs.markStarted(run.id, 'job-1');
        await runs.markCompleted(run.id, 'Opened a pull request');

        expect(await types()).toEqual(
            typesOf(ActivityActionType.AGENT_RUN_STARTED, ActivityActionType.AGENT_RUN_COMPLETED),
        );
    });

    it('does not say that a run in the cloud started before its budget let it through', async () => {
        const run = await seedRun();

        await runs.markStarted(run.id, null);

        expect(await types()).toEqual([]);
    });

    it('is one entry with what the route knows about the cancel', async () => {
        const run = await seedRun();

        await runs.cancel(run.id, USER);
        await activityLog.logRunEnd(run.id, {
            userId: USER,
            action: 'agent_run_cancelled',
            actionType: ActivityActionType.AGENT_RUN_CANCELLED,
            status: ActivityStatus.COMPLETED,
            summary: 'cancelled',
            details: { control: 'cancel' },
        });

        expect(await types()).toEqual([ActivityActionType.AGENT_RUN_CANCELLED]);
        expect((await endOf(run)).details).toMatchObject({ control: 'cancel', taskId: TASK });
    });

    it('says stopped, not finished, for a run that was asked to stop or left half-way', async () => {
        const asked = await seedRun({ status: 'running', interruptRequested: true });
        const parked = await seedRun({ status: 'running' });

        await runs.markCompleted(asked.id, 'Stopped after two of five steps');
        await runs.parkStaleRunning([parked.id], 'No sign of life for two hours');

        expect((await endOf(asked)).actionType).toBe(ActivityActionType.AGENT_RUN_CANCELLED);
        expect((await endOf(parked)).actionType).toBe(ActivityActionType.AGENT_RUN_CANCELLED);
    });

    it('replaces an earlier end by the last one and moves it to now', async () => {
        const run = await seedRun({ status: 'running' });
        const earlier = new Date(Date.now() - 10 * 60_000);
        await table.save(
            table.create({
                userId: USER,
                action: 'agent_run_failed',
                actionType: ActivityActionType.AGENT_RUN_FAILED,
                status: ActivityStatus.FAILED,
                summary: 'Billing had a run fail',
                details: { errorMessage: 'the first try failed' },
                ingestEventId: `run:${run.id}:ended`,
                createdAt: earlier,
            }),
        );
        await runTable.update(run.id, { createdAt: earlier });

        await runs.markCompleted(run.id, 'Done');

        const [end, ...others] = await entries();
        expect(others).toEqual([]);
        expect(end.actionType).toBe(ActivityActionType.AGENT_RUN_COMPLETED);
        expect(end.status).toBe(ActivityStatus.COMPLETED);
        expect(end.details).not.toHaveProperty('errorMessage');
        expect(end.createdAt.getTime()).toBeGreaterThan(earlier.getTime());
    });

    it('has one entry for a run its budget refused, and it names the budget', async () => {
        const run = await seedRun({ triggerKind: 'heartbeat', taskId: null });
        const service = makeService();
        jest.spyOn(service, 'checkBudget').mockResolvedValue({
            allowed: false,
            reason: 'over-cap',
            currentSpendCents: 500,
            capCents: 500,
            periodStart: new Date(),
            periodEnd: new Date(),
        } as never);

        await runInTheCloud(run, 'heartbeat', service);

        expect(await types()).toEqual([ActivityActionType.AGENT_BUDGET_EXCEEDED]);
        expect(track).toHaveBeenLastCalledWith(
            expect.objectContaining({
                actionType: ActivityActionType.AGENT_BUDGET_EXCEEDED,
                details: expect.objectContaining({ runId: run.id }),
            }),
        );
    });

    it('says nothing about a scheduled run that gave way to a later one', async () => {
        const run = await seedRun({ triggerKind: 'heartbeat', taskId: null });

        await runs.markFailed(run.id, 'superseded: a later heartbeat claimed the Agent');

        expect(await types()).toEqual([]);
    });

    it('goes on and ends the run when no entry can be written', async () => {
        jest.spyOn(table, 'save').mockRejectedValue(new Error('activity table locked'));
        const run = await seedRun();

        const result = await runInTheCloud(run);

        expect(result.status).toBe('dispatched');
        expect((await runs.findById(run.id))?.status).toBe('completed');
        expect(await types()).toEqual([]);
    });
});
