import { ActivityLogService } from '../../activity-log/activity-log.service';
import { ActivityActionType, ActivityStatus } from '../../entities/activity-log.types';
import { AgentRunService } from '../agent-run.service';
import { PromptAssemblerService } from '../prompt-assembler.service';
import {
    AgentAvatarMode,
    AgentIdleBehavior,
    AgentScope,
    AgentStatus,
} from '../../entities/agent.entity';
import type { Agent } from '../../entities/agent.entity';

/** AW-04 FR-53..56: the activity list shows when a run starts and how it ends. */
function makeAgent(over: Partial<Agent> = {}): Agent {
    return {
        id: 'a1',
        userId: 'u1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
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

describe('AgentRunService: activity of a run', () => {
    let rows: Array<Record<string, any>>;
    let runs: any;
    let dispatch: jest.Mock;
    let writeEntry: jest.Mock;

    const answer = {
        text: 'Done',
        toolCalls: [],
        finishReason: 'stop',
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        model: 'gpt-4o-mini',
    };

    beforeEach(() => {
        rows = [];
        runs = {
            findById: jest.fn().mockResolvedValue({ triggerKind: 'task' }),
            findByAgent: jest.fn().mockResolvedValue([]),
            markFailed: jest.fn().mockResolvedValue(undefined),
            markCompleted: jest.fn().mockResolvedValue(undefined),
            addTokens: jest.fn().mockResolvedValue(undefined),
        };
        dispatch = jest.fn().mockResolvedValue(answer);
        writeEntry = jest.fn(async (entry: Record<string, unknown>) => {
            rows.push(entry);
            return entry;
        });
    });

    /** The real service over a table in memory, so a second write is really the same key. */
    function makeActivityLog(): ActivityLogService {
        const table = {
            create: writeEntry,
            findByUserAndIngestEventId: async (userId: string, key: string) =>
                rows.find((row) => row.userId === userId && row.ingestEventId === key) ?? null,
        };
        return new ActivityLogService(table as never, {} as never, {} as never);
    }

    function makeService(): AgentRunService {
        return new AgentRunService(
            { findById: jest.fn().mockResolvedValue(makeAgent()) } as any,
            runs,
            { append: jest.fn().mockResolvedValue(undefined) } as any,
            { findByAgentId: jest.fn().mockResolvedValue(null) } as any,
            new PromptAssemblerService(),
            { resolveActive: jest.fn().mockResolvedValue([]) } as any,
            makeActivityLog(),
            { postReply: jest.fn().mockResolvedValue({ messageId: 'm1' }) } as any,
            { finishTask: jest.fn().mockResolvedValue({ status: 'done' }) } as any,
            { resolveAllowedTools: jest.fn().mockReturnValue([]) } as any,
            { dispatch } as any,
        );
    }

    const run = { runId: 'r1', agentId: 'a1', userId: 'u1', immediateInput: 'Write the invoice' };
    const types = () => rows.map((row) => row.actionType);

    it.each([
        ['task', 'task' as const],
        ['chat', 'chat' as const],
        ['conversation', 'chat' as const],
        ['manual', 'heartbeat' as const],
        ['event', 'heartbeat' as const],
    ])(
        'writes one entry at the start and one at the end of a %s run',
        async (triggerKind, kind) => {
            runs.findById.mockResolvedValue({ triggerKind });

            await makeService().execute({ ...run, kind, taskId: 't1' });

            expect(types()).toEqual([
                ActivityActionType.AGENT_RUN_STARTED,
                ActivityActionType.AGENT_RUN_COMPLETED,
            ]);
            expect(rows[1].details).toMatchObject({ runId: 'r1', taskId: 't1', triggerKind });
        },
    );

    it('names the Agent and puts the entry in its own Organization', async () => {
        await makeService().execute({ ...run, kind: 'task', taskId: 't1' });

        for (const row of rows) {
            expect(row).toMatchObject({
                userId: 'u1',
                tenantId: 'tenant-1',
                organizationId: 'org-1',
                actorKind: 'agent',
                actorAgentId: 'a1',
                actorLabel: 'Billing',
                status: ActivityStatus.COMPLETED,
            });
        }
    });

    it('says that a run failed, and why', async () => {
        dispatch.mockRejectedValue(new Error('the model did not answer'));

        await makeService().execute({ ...run, kind: 'task', taskId: 't1' });

        expect(types()).toEqual([
            ActivityActionType.AGENT_RUN_STARTED,
            ActivityActionType.AGENT_RUN_FAILED,
        ]);
        expect(rows[1].status).toBe(ActivityStatus.FAILED);
        expect(rows[1].details.errorMessage).toContain('the model did not answer');
    });

    it('writes nothing more when the same run executes again', async () => {
        const service = makeService();
        await service.execute({ ...run, kind: 'task', taskId: 't1' });
        await service.execute({ ...run, kind: 'task', taskId: 't1' });

        expect(rows).toHaveLength(2);
    });

    it('keeps the entry a scheduled run always had, and only that one', async () => {
        runs.findById.mockResolvedValue({ triggerKind: 'heartbeat' });

        await makeService().execute({ ...run, kind: 'heartbeat' });

        expect(types()).toEqual([ActivityActionType.AGENT_HEARTBEAT_COMPLETED]);
    });

    it('puts the entry of a scheduled run in the Organization of the Agent', async () => {
        runs.findById.mockResolvedValue({ triggerKind: 'heartbeat' });

        await makeService().execute({ ...run, kind: 'heartbeat' });

        expect(rows[0]).toMatchObject({ tenantId: 'tenant-1', organizationId: 'org-1' });
    });

    it('does not say that a run finished when the person cancelled it meanwhile', async () => {
        dispatch.mockImplementation(async () => {
            runs.findById.mockResolvedValue({ triggerKind: 'task', status: 'cancelled' });
            return answer;
        });

        await makeService().execute({ ...run, kind: 'task', taskId: 't1' });

        expect(types()).toEqual([ActivityActionType.AGENT_RUN_STARTED]);
    });

    it.each([
        ['task' as const, ActivityActionType.AGENT_RUN_FAILED],
        ['heartbeat' as const, ActivityActionType.AGENT_HEARTBEAT_FAILED],
    ])(
        'says that a %s run failed when it was stopped before its last answer came',
        async (kind, actionType) => {
            const errorMessage = 'The run reached its time limit of 60 seconds and was stopped.';
            dispatch.mockImplementation(async () => {
                runs.findById.mockResolvedValue({
                    triggerKind: kind,
                    status: 'failed',
                    errorMessage,
                });
                return answer;
            });
            runs.findById.mockResolvedValue({ triggerKind: kind });

            await makeService().execute({ ...run, kind });

            const ended = rows[rows.length - 1];
            expect(ended).toMatchObject({ actionType, status: ActivityStatus.FAILED });
            expect(ended.details.errorMessage).toBe(errorMessage);
        },
    );

    it('never lets the activity list stop a run', async () => {
        runs.findById.mockRejectedValue(new Error('database gone'));

        const result = await makeService().execute({ ...run, kind: 'task', taskId: 't1' });

        expect(result.status).toBe('dispatched');
        expect(types()).toHaveLength(2);
    });

    it('goes on and ends the run when no entry can be written', async () => {
        writeEntry.mockRejectedValue(new Error('activity table locked'));

        const result = await makeService().execute({ ...run, kind: 'task', taskId: 't1' });

        expect(writeEntry).toHaveBeenCalledTimes(2);
        expect(result.status).toBe('dispatched');
        expect(runs.markCompleted).toHaveBeenCalled();
        expect(runs.markFailed).not.toHaveBeenCalled();
    });
});
