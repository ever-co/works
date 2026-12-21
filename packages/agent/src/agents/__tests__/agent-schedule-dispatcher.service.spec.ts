import {
    AgentScheduleDispatcherService,
    type AgentHeartbeatTrigger,
} from '../agent-schedule-dispatcher.service';
import {
    AgentScope,
    AgentStatus,
    AgentAvatarMode,
    AgentIdleBehavior,
} from '../../entities/agent.entity';
import type { Agent } from '../../entities/agent.entity';

const everScope = {
    tenantId: '11111111-1111-4111-8111-111111111111',
    organizationId: '22222222-2222-4222-8222-222222222222',
};

function makeAgent(over: Partial<Agent> = {}): Agent {
    return {
        id: 'a1',
        userId: 'u1',
        scope: AgentScope.TENANT,
        missionId: null,
        ideaId: null,
        workId: null,
        name: 'CEO',
        slug: 'ceo',
        title: null,
        capabilities: null,
        aiProviderId: null,
        modelId: null,
        maxSkillContextTokens: 4000,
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
        heartbeatCadence: '*/5 * * * *',
        idleBehavior: AgentIdleBehavior.PROPOSE,
        nextHeartbeatAt: new Date('2026-05-26T12:00:00Z'),
        lastRunAt: null,
        lastRunStatus: null,
        errorCount: 0,
        pauseAfterFailures: 3,
        avatarMode: AgentAvatarMode.INITIALS,
        avatarIcon: null,
        avatarImageUploadId: null,
        soulMd: null,
        agentsMd: null,
        heartbeatMd: null,
        toolsMd: null,
        agentYml: null,
        contentHash: null,
        tenantId: null,
        organizationId: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...over,
    } as Agent;
}

describe('AgentScheduleDispatcherService', () => {
    let agentRepo: any;
    let runRepo: any;
    let svc: AgentScheduleDispatcherService;
    let trigger: jest.Mocked<AgentHeartbeatTrigger>;

    beforeEach(() => {
        agentRepo = {
            findDueForHeartbeat: jest.fn().mockResolvedValue([]),
            tryClaimForRun: jest.fn(),
            findStuckRunning: jest.fn().mockResolvedValue([]),
            updateById: jest.fn().mockResolvedValue(undefined),
            // Review-fix C11: dispatcher releases the CAS claim on
            // enqueue failure so the Agent doesn't stay stuck in RUNNING
            // until the 30-min recovery sweep.
            releaseAfterRun: jest.fn().mockResolvedValue(undefined),
        };
        runRepo = {
            createQueued: jest.fn().mockResolvedValue({ id: 'run-1' }),
            markDispatchFailed: jest.fn().mockResolvedValue(undefined),
        };
        trigger = { enqueue: jest.fn().mockResolvedValue({ runId: 'trd-1' }) };
        svc = new AgentScheduleDispatcherService(agentRepo, runRepo);
    });

    it('returns an empty summary when no Agents are due', async () => {
        const summary = await svc.dispatchDue(trigger);
        expect(summary.dueCount).toBe(0);
        expect(summary.dispatched).toBe(0);
        expect(trigger.enqueue).not.toHaveBeenCalled();
    });

    it('dispatches one due Agent — happy path', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);

        const summary = await svc.dispatchDue(trigger);

        expect(summary.dueCount).toBe(1);
        expect(summary.dispatched).toBe(1);
        expect(summary.skipped).toBe(0);
        expect(summary.failed).toBe(0);
        expect(runRepo.createQueued).toHaveBeenCalledWith(
            expect.objectContaining({ agentId: 'a1', userId: 'u1', triggerKind: 'heartbeat' }),
        );
        expect(trigger.enqueue).toHaveBeenCalledWith(
            expect.objectContaining({ agentId: 'a1', userId: 'u1', runId: 'run-1' }),
        );
    });

    it('persists the due Agent tenant and Organization on its heartbeat run', async () => {
        const agent = makeAgent({ ...everScope });
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);

        await svc.dispatchDue(trigger);

        expect(runRepo.createQueued).toHaveBeenCalledWith(
            expect.objectContaining({
                agentId: 'a1',
                userId: 'u1',
                triggerKind: 'heartbeat',
                ...everScope,
            }),
        );
    });

    it('keeps a legacy personal heartbeat run explicitly personal', async () => {
        const agent = makeAgent({ tenantId: null, organizationId: null });
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);

        await svc.dispatchDue(trigger);

        expect(runRepo.createQueued).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: null, organizationId: null }),
        );
    });

    it('race-safety: when two workers see the same due row, only the one that wins tryClaimForRun dispatches', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        // Simulate a second worker beat us — CAS returns null.
        agentRepo.tryClaimForRun.mockResolvedValueOnce(null);

        const summary = await svc.dispatchDue(trigger);

        expect(summary.dispatched).toBe(0);
        expect(summary.skipped).toBe(1);
        expect(trigger.enqueue).not.toHaveBeenCalled();
        expect(runRepo.createQueued).not.toHaveBeenCalled();
    });

    it('handles dispatch failure: increments failed count + logs, does NOT throw', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);
        trigger.enqueue.mockRejectedValueOnce(new Error('Trigger.dev down'));

        const summary = await svc.dispatchDue(trigger);

        expect(summary.failed).toBe(1);
        expect(summary.entries[0].outcome).toBe('failed');
        expect(summary.entries[0].message).toMatch(/Trigger\.dev down/);
    });

    it('reconciles the pre-created AgentRun when heartbeat enqueue fails', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);
        trigger.enqueue.mockRejectedValueOnce(new Error('Trigger.dev down'));

        await svc.dispatchDue(trigger);

        // Without this the row stays `queued` forever and the next heartbeat
        // adopts the orphan via findInFlightForAgent instead of recording the
        // dispatch failure. Mirrors what dispatchOne already does.
        expect(runRepo.markDispatchFailed).toHaveBeenCalledWith(
            'run-1',
            expect.stringContaining('dispatch-failed: Trigger.dev down'),
        );
    });

    it('does NOT reconcile a run that was never created (claim lost before createQueued)', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(null);

        await svc.dispatchDue(trigger);

        expect(runRepo.createQueued).not.toHaveBeenCalled();
        expect(runRepo.markDispatchFailed).not.toHaveBeenCalled();
    });

    it('does NOT reconcile when the enqueue succeeded', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);

        await svc.dispatchDue(trigger);

        expect(runRepo.markDispatchFailed).not.toHaveBeenCalled();
    });

    it('survives a reconciliation failure without derailing the dispatch loop', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);
        trigger.enqueue.mockRejectedValueOnce(new Error('Trigger.dev down'));
        runRepo.markDispatchFailed.mockRejectedValueOnce(new Error('DB down'));

        const summary = await svc.dispatchDue(trigger);

        // The CAS claim must still be released even if reconciliation threw —
        // otherwise the Agent stays stuck in RUNNING until the 30-min sweep.
        expect(summary.failed).toBe(1);
        expect(agentRepo.releaseAfterRun).toHaveBeenCalled();
    });

    it('Review-fix C11: releases the CAS claim when enqueue fails after a successful claim', async () => {
        const agent = makeAgent();
        const originalNext = agent.nextHeartbeatAt;
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(originalNext);
        trigger.enqueue.mockRejectedValueOnce(new Error('queue full'));

        await svc.dispatchDue(trigger);

        expect(agentRepo.releaseAfterRun).toHaveBeenCalledWith(
            agent.id,
            originalNext,
            'dispatch-failed',
        );
    });

    it('Review-fix C11: does NOT call releaseAfterRun when tryClaimForRun returned null (we never claimed)', async () => {
        const agent = makeAgent();
        agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
        agentRepo.tryClaimForRun.mockResolvedValueOnce(null);

        await svc.dispatchDue(trigger);

        expect(agentRepo.releaseAfterRun).not.toHaveBeenCalled();
    });

    it('recovers stuck-running Agents by resetting status + computing fresh nextHeartbeatAt', async () => {
        const stuck = makeAgent({
            id: 'a2',
            status: AgentStatus.RUNNING,
            lastRunAt: new Date(Date.now() - 2 * 60 * 60_000),
            heartbeatCadence: '*/5 * * * *',
        });
        agentRepo.findStuckRunning.mockResolvedValueOnce([stuck]);

        const summary = await svc.dispatchDue(trigger);

        expect(summary.recoveredStuck).toBe(1);
        expect(agentRepo.updateById).toHaveBeenCalledWith(
            'a2',
            expect.objectContaining({
                status: AgentStatus.ACTIVE,
                lastRunStatus: 'recovered-stuck',
            }),
        );
    });

    describe('idle behavior (agents/spec.md §5.2)', () => {
        beforeEach(() => {
            agentRepo.hasOpenAssignedTasks = jest.fn().mockResolvedValue(false);
            agentRepo.skipDueHeartbeat = jest.fn().mockResolvedValue(true);
        });

        it('noop with nothing assigned skips the tick: no claim, no run, no enqueue', async () => {
            const agent = makeAgent({ idleBehavior: AgentIdleBehavior.NOOP });
            agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);

            const summary = await svc.dispatchDue(trigger);

            expect(summary.dispatched).toBe(0);
            expect(summary.skipped).toBe(1);
            expect(summary.entries[0]).toEqual(
                expect.objectContaining({ outcome: 'skipped', message: 'idle-noop' }),
            );
            expect(agentRepo.hasOpenAssignedTasks).toHaveBeenCalledWith('a1');
            expect(agentRepo.tryClaimForRun).not.toHaveBeenCalled();
            expect(runRepo.createQueued).not.toHaveBeenCalled();
            expect(trigger.enqueue).not.toHaveBeenCalled();
        });

        it('noop with nothing assigned moves the heartbeat to its next slot, nothing else', async () => {
            const agent = makeAgent({ idleBehavior: AgentIdleBehavior.NOOP });
            agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
            const before = Date.now();

            await svc.dispatchDue(trigger);

            expect(agentRepo.skipDueHeartbeat).toHaveBeenCalledTimes(1);
            const [agentId, dueAt, nextSlot] = agentRepo.skipDueHeartbeat.mock.calls[0];
            expect(agentId).toBe('a1');
            expect(dueAt).toEqual(agent.nextHeartbeatAt);
            // `*/5 * * * *`: the next fire after now, so the Schedules page
            // never shows an overdue heartbeat for an idle Agent.
            expect(nextSlot).toBeInstanceOf(Date);
            expect(nextSlot.getTime()).toBeGreaterThan(before);
            expect(nextSlot.getTime()).toBeLessThanOrEqual(before + 5 * 60_000);
            // The last run stays the last heartbeat that ran: no release,
            // no error count, no stuck recovery.
            expect(agentRepo.releaseAfterRun).not.toHaveBeenCalled();
            expect(agentRepo.updateById).not.toHaveBeenCalled();
        });

        it('noop with nothing assigned reports a lost skip as already claimed', async () => {
            const agent = makeAgent({ idleBehavior: AgentIdleBehavior.NOOP });
            agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
            agentRepo.skipDueHeartbeat.mockResolvedValueOnce(false);

            const summary = await svc.dispatchDue(trigger);

            expect(summary.skipped).toBe(1);
            expect(summary.entries[0].message).toBe('already claimed');
            expect(trigger.enqueue).not.toHaveBeenCalled();
        });

        it('noop with an open Task assigned still runs its heartbeat as before', async () => {
            const agent = makeAgent({ idleBehavior: AgentIdleBehavior.NOOP });
            agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
            agentRepo.hasOpenAssignedTasks.mockResolvedValueOnce(true);
            agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);

            const summary = await svc.dispatchDue(trigger);

            expect(summary.dispatched).toBe(1);
            expect(agentRepo.skipDueHeartbeat).not.toHaveBeenCalled();
            expect(runRepo.createQueued).toHaveBeenCalledWith(
                expect.objectContaining({ agentId: 'a1', triggerKind: 'heartbeat' }),
            );
            expect(trigger.enqueue).toHaveBeenCalledTimes(1);
        });

        it('noop runs its heartbeat when its Tasks cannot be read', async () => {
            const agent = makeAgent({ idleBehavior: AgentIdleBehavior.NOOP });
            agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
            agentRepo.hasOpenAssignedTasks.mockRejectedValueOnce(new Error('DB down'));
            agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);

            const summary = await svc.dispatchDue(trigger);

            expect(summary.dispatched).toBe(1);
            expect(agentRepo.skipDueHeartbeat).not.toHaveBeenCalled();
        });

        it.each([AgentIdleBehavior.PROPOSE, AgentIdleBehavior.OBSERVE])(
            '%s with nothing assigned dispatches the heartbeat without reading Tasks',
            async (idleBehavior) => {
                const agent = makeAgent({ idleBehavior });
                agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
                agentRepo.tryClaimForRun.mockResolvedValueOnce(agent.nextHeartbeatAt);

                const summary = await svc.dispatchDue(trigger);

                expect(summary.dispatched).toBe(1);
                expect(agentRepo.hasOpenAssignedTasks).not.toHaveBeenCalled();
                expect(agentRepo.skipDueHeartbeat).not.toHaveBeenCalled();
                expect(trigger.enqueue).toHaveBeenCalledTimes(1);
            },
        );

        it('Run now on a noop Agent with nothing assigned still dispatches', async () => {
            const agent = makeAgent({ idleBehavior: AgentIdleBehavior.NOOP });
            agentRepo.findById = jest.fn().mockResolvedValue(agent);
            agentRepo.tryClaimForManualRun = jest.fn().mockResolvedValue({
                priorNextHeartbeatAt: agent.nextHeartbeatAt,
                priorStatus: AgentStatus.ACTIVE,
            });

            const result = await svc.dispatchOne(trigger, 'a1');

            expect(result).toEqual({ outcome: 'dispatched', runId: 'run-1' });
            expect(agentRepo.hasOpenAssignedTasks).not.toHaveBeenCalled();
            expect(runRepo.createQueued).toHaveBeenCalledWith(
                expect.objectContaining({ triggerKind: 'manual' }),
            );
        });
    });

    it('honors the dispatcher-enabled feature flag (env override)', async () => {
        const oldEnv = process.env.AGENTS_DISPATCHER_ENABLED;
        process.env.AGENTS_DISPATCHER_ENABLED = 'false';
        try {
            const agent = makeAgent();
            agentRepo.findDueForHeartbeat.mockResolvedValueOnce([agent]);
            const summary = await svc.dispatchDue(trigger);
            expect(summary.dispatched).toBe(0);
            expect(agentRepo.findDueForHeartbeat).not.toHaveBeenCalled();
        } finally {
            if (oldEnv === undefined) {
                delete process.env.AGENTS_DISPATCHER_ENABLED;
            } else {
                process.env.AGENTS_DISPATCHER_ENABLED = oldEnv;
            }
        }
    });
});
