import type { AgentRepository } from '../../database/repositories/agent.repository';
import type { AgentRunRepository } from '../../database/repositories/agent-run.repository';
import { AgentStatus, type Agent } from '../../entities/agent.entity';
import { AgentScheduleDispatcherService } from '../agent-schedule-dispatcher.service';

/**
 * A refused dispatch gives the Agent back the slot it had before the claim.
 * A cadence saved while the claim was held reached the row without a slot,
 * because only an active Agent gets one there, so that old slot belonged to
 * the old cadence: a manual Agent set to "every day at 9" kept no slot at
 * all. The slot now comes from the cadence the Agent has when it is released.
 */
const HOURLY = '0 * * * *';
const DAILY = '0 9 * * *';
const DUE_AT = new Date('2026-12-22T08:00:00.000Z');

function agentWith(over: Partial<Agent>): Agent {
    return {
        id: 'a1',
        userId: 'u1',
        status: AgentStatus.ACTIVE,
        heartbeatCadence: HOURLY,
        nextHeartbeatAt: DUE_AT,
        ...over,
    } as Agent;
}

function isNineOClock(slot: unknown): boolean {
    if (!(slot instanceof Date)) return false;
    const onTheHour = slot.getUTCMinutes() === 0;
    return onTheHour && slot.getUTCHours() === 9;
}

describe('AgentScheduleDispatcherService: a cadence saved while a refused claim was held', () => {
    let agentRepo: {
        findById: jest.Mock;
        findDueForHeartbeat: jest.Mock;
        findStuckRunning: jest.Mock;
        tryClaimForRun: jest.Mock;
        tryClaimForManualRun: jest.Mock;
        releaseAfterUncountedRun: jest.Mock;
        releaseAfterManualRunFailure: jest.Mock;
    };
    let runRepo: { createQueued: jest.Mock; markDispatchFailed: jest.Mock };
    let trigger: { enqueue: jest.Mock };
    let svc: AgentScheduleDispatcherService;

    beforeEach(() => {
        agentRepo = {
            findById: jest.fn(),
            findDueForHeartbeat: jest.fn().mockResolvedValue([]),
            findStuckRunning: jest.fn().mockResolvedValue([]),
            tryClaimForRun: jest.fn().mockResolvedValue(DUE_AT),
            tryClaimForManualRun: jest.fn(),
            releaseAfterUncountedRun: jest.fn().mockResolvedValue(undefined),
            releaseAfterManualRunFailure: jest.fn().mockResolvedValue(undefined),
        };
        runRepo = {
            createQueued: jest.fn().mockResolvedValue({ id: 'run-1' }),
            markDispatchFailed: jest.fn().mockResolvedValue(undefined),
        };
        trigger = { enqueue: jest.fn().mockRejectedValue(new Error('queue full')) };
        svc = new AgentScheduleDispatcherService(
            agentRepo as unknown as AgentRepository,
            runRepo as unknown as AgentRunRepository,
        );
    });

    describe('a scheduled heartbeat that could not be queued', () => {
        beforeEach(() => {
            agentRepo.findDueForHeartbeat.mockResolvedValue([agentWith({})]);
        });

        it('keeps the due slot when the cadence did not change', async () => {
            agentRepo.findById.mockResolvedValue(agentWith({}));

            await svc.dispatchDue(trigger);

            expect(agentRepo.releaseAfterUncountedRun).toHaveBeenCalledWith(
                'a1',
                DUE_AT,
                'dispatch-failed',
            );
        });

        it('takes the slot from a cadence saved during the claim', async () => {
            agentRepo.findById.mockResolvedValue(agentWith({ heartbeatCadence: DAILY }));

            await svc.dispatchDue(trigger);

            const [, slot] = agentRepo.releaseAfterUncountedRun.mock.calls[0];
            expect(isNineOClock(slot)).toBe(true);
        });

        it('leaves no slot once the Agent was set to manual during the claim', async () => {
            agentRepo.findById.mockResolvedValue(agentWith({ heartbeatCadence: 'manual' }));

            await svc.dispatchDue(trigger);

            expect(agentRepo.releaseAfterUncountedRun).toHaveBeenCalledWith(
                'a1',
                null,
                'dispatch-failed',
            );
        });

        it('keeps the due slot when the Agent cannot be read again', async () => {
            agentRepo.findById.mockRejectedValue(new Error('database down'));

            await svc.dispatchDue(trigger);

            expect(agentRepo.releaseAfterUncountedRun).toHaveBeenCalledWith(
                'a1',
                DUE_AT,
                'dispatch-failed',
            );
        });
    });

    describe('a "Run now" that could not be queued', () => {
        it('schedules a manual Agent that got a daily cadence during the claim', async () => {
            agentRepo.findById
                .mockResolvedValueOnce(
                    agentWith({ heartbeatCadence: 'manual', nextHeartbeatAt: null }),
                )
                .mockResolvedValueOnce(agentWith({ heartbeatCadence: DAILY }));
            agentRepo.tryClaimForManualRun.mockResolvedValue({
                priorStatus: AgentStatus.ACTIVE,
                priorNextHeartbeatAt: null,
            });

            const result = await svc.dispatchOne(trigger, 'a1');

            expect(result.outcome).toBe('failed');
            const [, prior] = agentRepo.releaseAfterManualRunFailure.mock.calls[0];
            expect(prior.priorStatus).toBe(AgentStatus.ACTIVE);
            expect(isNineOClock(prior.priorNextHeartbeatAt)).toBe(true);
        });

        it('keeps the slot from before the claim when the cadence did not change', async () => {
            agentRepo.findById.mockResolvedValue(agentWith({}));
            agentRepo.tryClaimForManualRun.mockResolvedValue({
                priorStatus: AgentStatus.ACTIVE,
                priorNextHeartbeatAt: DUE_AT,
            });

            await svc.dispatchOne(trigger, 'a1');

            expect(agentRepo.releaseAfterManualRunFailure).toHaveBeenCalledWith(
                'a1',
                { priorStatus: AgentStatus.ACTIVE, priorNextHeartbeatAt: DUE_AT },
                'dispatch-failed',
            );
        });

        it('gives an Agent its failures had stopped no slot, without reading it again', async () => {
            agentRepo.findById.mockResolvedValue(
                agentWith({
                    status: AgentStatus.ERROR,
                    heartbeatCadence: 'manual',
                    nextHeartbeatAt: null,
                }),
            );
            agentRepo.tryClaimForManualRun.mockResolvedValue({
                priorStatus: AgentStatus.ERROR,
                priorNextHeartbeatAt: null,
            });

            await svc.dispatchOne(trigger, 'a1');

            expect(agentRepo.releaseAfterManualRunFailure).toHaveBeenCalledWith(
                'a1',
                { priorStatus: AgentStatus.ERROR, priorNextHeartbeatAt: null },
                'dispatch-failed',
            );
            expect(agentRepo.findById).toHaveBeenCalledTimes(1);
        });
    });
});
