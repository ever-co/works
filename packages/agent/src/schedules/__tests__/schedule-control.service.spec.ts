import {
    BadRequestException,
    ConflictException,
    NotFoundException,
    ServiceUnavailableException,
} from '@nestjs/common';
import { ScheduleControlService, parseScheduleId } from '../schedule-control.service';
import { buildScheduleControls } from '../schedule-controls';
import type { ScheduleView } from '../schedule-view.types';
import { ActivityActionType, ActivityStatus } from '../../entities/activity-log.types';

const CTX = { userId: 'user-1', tenantId: 'tenant-1', organizationId: 'org-1' };
const SCOPE = { tenantId: 'tenant-1', organizationId: 'org-1' };

function view(over: Partial<ScheduleView>): ScheduleView {
    const base: ScheduleView = {
        id: 'recurring_task:task-1',
        sourceType: 'recurring_task',
        ownerType: 'task',
        ownerId: 'task-1',
        ownerName: 'Morning inbox scan',
        ownerLink: '/tasks/task-1',
        cadenceRaw: '0 7 * * *',
        cadenceHuman: 'Every day at 07:00',
        nextRunAt: '2026-09-15T07:00:00.000Z',
        lastRunAt: null,
        lastRunStatus: null,
        status: 'active',
        enabled: true,
        pausedAt: null,
        health: { ok: true, reason: null, reasonKey: null, repair: 'none', checkedAt: null },
        ...over,
    };
    base.controls = buildScheduleControls(base);
    return base;
}

function build(rows: ScheduleView[]) {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const schedules = {
        findOne: jest.fn(async (_scope: unknown, id: string) => byId.get(id) ?? null),
    };
    const tasks = {
        runRecurringNow: jest.fn().mockResolvedValue({
            templateId: 'task-1',
            instanceId: 'instance-1',
            instanceSlug: 'T-9',
            nextOccurrenceAt: new Date('2026-09-15T07:00:00.000Z'),
            runs: [{ agentId: 'agent-1', runId: 'run-1', dispatched: true, parked: false }],
        }),
        pauseRecurrence: jest.fn().mockResolvedValue({}),
        resumeRecurrence: jest.fn().mockResolvedValue({}),
        duplicateRecurrence: jest
            .fn()
            .mockResolvedValue({ id: 'task-2', title: 'Morning inbox scan (copy)' }),
        reassignRecurrence: jest.fn().mockResolvedValue({
            changed: true,
            previousAgentIds: ['agent-1'],
            agentName: 'Nora',
        }),
    };
    const agents = {
        getOne: jest.fn().mockResolvedValue({}),
        pauseHeartbeat: jest.fn().mockResolvedValue({}),
        resumeHeartbeat: jest.fn().mockResolvedValue({}),
    };
    const dispatcher = {
        dispatchOne: jest.fn().mockResolvedValue({ outcome: 'dispatched', runId: 'run-hb' }),
    };
    const trigger = { enqueue: jest.fn() };
    const missions = {
        runNow: jest
            .fn()
            .mockResolvedValue({ status: 'spawned', missionId: 'mission-1', ideasCreated: 3 }),
        pause: jest.fn().mockResolvedValue({}),
        resume: jest.fn().mockResolvedValue({}),
    };
    const inboundTriggers = {
        pause: jest.fn().mockResolvedValue({}),
        resume: jest.fn().mockResolvedValue({}),
    };
    const activityLog = { log: jest.fn().mockResolvedValue({}) };
    const workSchedules = {
        runUpdate: jest.fn().mockResolvedValue(undefined),
        pauseUpdates: jest.fn().mockResolvedValue(undefined),
        resumeUpdates: jest.fn().mockResolvedValue(undefined),
        syncData: jest.fn().mockResolvedValue({ outcome: 'skipped', reason: 'retry-backoff' }),
    };
    const service = new ScheduleControlService(
        schedules as never,
        tasks as never,
        agents as never,
        dispatcher as never,
        trigger as never,
        missions as never,
        inboundTriggers as never,
        activityLog as never,
        undefined,
        workSchedules as never,
    );
    return {
        service,
        workSchedules,
        schedules,
        tasks,
        agents,
        dispatcher,
        trigger,
        missions,
        inboundTriggers,
        activityLog,
    };
}

describe('parseScheduleId', () => {
    it('splits a well-formed id and rejects anything else', () => {
        expect(parseScheduleId('mission_tick:abc')).toEqual({
            sourceType: 'mission_tick',
            ownerKey: 'abc',
        });
        expect(parseScheduleId('nope:abc')).toBeNull();
        expect(parseScheduleId('mission_tick')).toBeNull();
        expect(parseScheduleId('mission_tick:a:b')).toBeNull();
        expect(parseScheduleId('mission_tick:')).toBeNull();
    });
});

describe('ScheduleControlService', () => {
    it('a foreign or missing schedule is a 404, and a malformed id a 400 — before any write', async () => {
        const { service, tasks } = build([]);
        await expect(service.runNow(CTX, 'recurring_task:someone-else')).rejects.toBeInstanceOf(
            NotFoundException,
        );
        await expect(service.pause(CTX, 'garbage')).rejects.toBeInstanceOf(BadRequestException);
        expect(tasks.pauseRecurrence).not.toHaveBeenCalled();
    });

    describe('duplicate and reassign', () => {
        it('copies a recurring Task and writes one activity entry with the copy', async () => {
            const { service, tasks, activityLog } = build([
                view({}),
                view({ id: 'recurring_task:task-2', ownerId: 'task-2' }),
            ]);
            const result = await service.duplicate(CTX, 'recurring_task:task-1');
            expect(tasks.duplicateRecurrence).toHaveBeenCalledWith('user-1', 'task-1', SCOPE);
            expect(result).toMatchObject({
                id: 'recurring_task:task-2',
                name: 'Morning inbox scan (copy)',
                ownerLink: '/tasks/task-2',
                schedule: { ownerId: 'task-2' },
            });
            expect(activityLog.log).toHaveBeenCalledTimes(1);
            expect(activityLog.log.mock.calls[0][0]).toMatchObject({
                userId: 'user-1',
                actionType: ActivityActionType.SCHEDULE_DUPLICATED,
                details: {
                    control: 'duplicate',
                    scheduleId: 'recurring_task:task-1',
                    after: { scheduleId: 'recurring_task:task-2', status: 'paused' },
                },
            });
        });

        it('hands it to another Agent and records who had it before', async () => {
            const { service, tasks, activityLog } = build([view({ agentName: 'Max' })]);
            await service.reassign(CTX, 'recurring_task:task-1', 'agent-2');
            expect(tasks.reassignRecurrence).toHaveBeenCalledWith(
                'user-1',
                'task-1',
                'agent-2',
                SCOPE,
            );
            expect(activityLog.log).toHaveBeenCalledTimes(1);
            expect(activityLog.log.mock.calls[0][0]).toMatchObject({
                actionType: ActivityActionType.SCHEDULE_REASSIGNED,
                details: {
                    before: { agentIds: ['agent-1'], agentName: 'Max' },
                    after: { agentIds: ['agent-2'], agentName: 'Nora' },
                },
            });

            tasks.reassignRecurrence.mockResolvedValueOnce({
                changed: false,
                previousAgentIds: ['agent-2'],
                agentName: 'Nora',
            });
            await service.reassign(CTX, 'recurring_task:task-1', 'agent-2');
            expect(activityLog.log).toHaveBeenCalledTimes(1);
        });

        it('refuses every other source, and a schedule that is not yours', async () => {
            const heartbeat = view({
                id: 'agent_heartbeat:agent-1',
                sourceType: 'agent_heartbeat',
            });
            const command = view({ id: 'node_schedule:cmd-1', sourceType: 'node_schedule' });
            const { service, tasks } = build([heartbeat, command]);
            for (const { id } of [heartbeat, command]) {
                const copy = await service.duplicate(CTX, id).catch((err) => err);
                expect(copy.getResponse()).toMatchObject({ code: 'SCHEDULE_NOT_DUPLICABLE' });
                const move = await service.reassign(CTX, id, 'agent-2').catch((err) => err);
                expect(move.getResponse()).toMatchObject({ code: 'SCHEDULE_NOT_REASSIGNABLE' });
            }
            await expect(
                service.duplicate(CTX, 'recurring_task:someone-else'),
            ).rejects.toBeInstanceOf(NotFoundException);
            expect(tasks.duplicateRecurrence).not.toHaveBeenCalled();
            expect(tasks.reassignRecurrence).not.toHaveBeenCalled();
        });
    });

    describe('run now', () => {
        it('recurring Task: `force` reaches the Task domain only when set', async () => {
            const { service, tasks } = build([view({})]);
            await service.runNow(CTX, 'recurring_task:task-1', { force: true });
            expect(tasks.runRecurringNow).toHaveBeenCalledWith('user-1', 'task-1', SCOPE, {
                force: true,
            });
            await service.runNow(CTX, 'recurring_task:task-1', { force: false });
            expect(tasks.runRecurringNow).toHaveBeenLastCalledWith('user-1', 'task-1', SCOPE);
        });

        it('recurring Task: delegates to the Task domain and echoes the unchanged next fire', async () => {
            const { service, tasks } = build([view({})]);
            const result = await service.runNow(CTX, 'recurring_task:task-1');
            expect(tasks.runRecurringNow).toHaveBeenCalledWith('user-1', 'task-1', SCOPE);
            expect(result).toEqual({
                kind: 'run',
                scheduleId: 'recurring_task:task-1',
                runIds: ['run-1'],
                parked: false,
                queuedReason: null,
                taskId: 'instance-1',
                nextRunAt: '2026-09-15T07:00:00.000Z',
            });
        });

        it('recurring Task: a deployment with no job runtime is a 503, never a silent success', async () => {
            const { service, tasks } = build([view({})]);
            tasks.runRecurringNow.mockResolvedValueOnce({
                templateId: 'task-1',
                instanceId: 'instance-1',
                instanceSlug: 'T-9',
                nextOccurrenceAt: null,
                runs: [
                    {
                        agentId: 'agent-1',
                        runId: null,
                        dispatched: false,
                        parked: false,
                        error: 'no-dispatcher',
                    },
                ],
            });
            await expect(service.runNow(CTX, 'recurring_task:task-1')).rejects.toBeInstanceOf(
                ServiceUnavailableException,
            );
        });

        it('refuses with the code the row health already declared', async () => {
            const { service, tasks } = build([
                view({
                    health: {
                        ok: false,
                        reason: 'no-agent',
                        reasonKey: 'noAgent',
                        repair: 'choice',
                        checkedAt: null,
                    },
                }),
            ]);
            const error = await service.runNow(CTX, 'recurring_task:task-1').catch((err) => err);
            expect(error).toBeInstanceOf(ConflictException);
            expect(error.getResponse()).toMatchObject({
                code: 'SCHEDULE_NO_AGENT',
                reasonKey: 'noAgent',
            });
            expect(tasks.runRecurringNow).not.toHaveBeenCalled();
        });

        it('heartbeat: goes through the Agent run-now dispatcher with the configured trigger', async () => {
            const row = view({
                id: 'agent_heartbeat:agent-1',
                sourceType: 'agent_heartbeat',
                ownerId: 'agent-1',
            });
            const { service, agents, dispatcher, trigger, activityLog } = build([row]);
            const result = await service.runNow(CTX, row.id);
            expect(agents.getOne).toHaveBeenCalledWith('user-1', 'agent-1', SCOPE);
            expect(dispatcher.dispatchOne).toHaveBeenCalledWith(trigger, 'agent-1');
            expect(result).toMatchObject({
                kind: 'run',
                runIds: ['run-hb'],
                nextRunAt: row.nextRunAt,
            });
            expect(activityLog.log).toHaveBeenCalledWith(
                expect.objectContaining({ actionType: ActivityActionType.SCHEDULE_EXECUTED }),
            );
        });

        it('heartbeat: an in-flight claim is SCHEDULE_ALREADY_RUNNING', async () => {
            const row = view({
                id: 'agent_heartbeat:agent-1',
                sourceType: 'agent_heartbeat',
                ownerId: 'agent-1',
            });
            const { service, dispatcher } = build([row]);
            dispatcher.dispatchOne.mockResolvedValueOnce({
                outcome: 'skipped',
                reason: 'already-claimed',
            });
            const error = await service.runNow(CTX, row.id).catch((err) => err);
            expect(error.getResponse()).toMatchObject({ code: 'SCHEDULE_ALREADY_RUNNING' });
        });

        it('heartbeat: without a trigger binding the control answers 503', async () => {
            const row = view({
                id: 'agent_heartbeat:agent-1',
                sourceType: 'agent_heartbeat',
                ownerId: 'agent-1',
            });
            const { schedules, agents, dispatcher } = build([row]);
            const service = new ScheduleControlService(
                schedules as never,
                undefined,
                agents as never,
                dispatcher as never,
                undefined,
            );
            await expect(service.runNow(CTX, row.id)).rejects.toBeInstanceOf(
                ServiceUnavailableException,
            );
        });

        it('Mission tick: raises Ideas and returns a Mission link with NO run id', async () => {
            const row = view({
                id: 'mission_tick:mission-1',
                sourceType: 'mission_tick',
                ownerType: 'mission',
                ownerId: 'mission-1',
                ownerLink: '/missions/mission-1',
            });
            const { service, missions } = build([row]);
            const result = await service.runNow(CTX, row.id);
            expect(missions.runNow).toHaveBeenCalledWith('user-1', 'mission-1', SCOPE);
            expect(result).toEqual({
                kind: 'mission-tick',
                scheduleId: row.id,
                missionId: 'mission-1',
                ownerLink: '/missions/mission-1',
                outcome: 'spawned',
                ideasCreated: 3,
                ideasQueued: null,
            });
            expect(result).not.toHaveProperty('runIds');
        });

        it('inbound Trigger and Work-owned rows refuse with their declared reason', async () => {
            const trigger = view({
                id: 'inbound_trigger:t-1',
                sourceType: 'inbound_trigger',
                ownerId: 't-1',
            });
            const work = view({ id: 'data_sync:w-1', sourceType: 'data_sync', ownerId: 'w-1' });
            const { service } = build([trigger, work]);
            const triggerError = await service.runNow(CTX, trigger.id).catch((err) => err);
            expect(triggerError.getResponse()).toMatchObject({
                code: 'SCHEDULE_CONTROL_UNAVAILABLE',
                reasonKey: 'eventDriven',
            });
            const workError = await service.pause(CTX, work.id).catch((err) => err);
            expect(workError.getResponse()).toMatchObject({ reasonKey: 'managedOnWork' });
        });
    });

    describe('the schedules of a Work', () => {
        const update = (over: Partial<ScheduleView> = {}) =>
            view({
                id: 'work_schedule:w-1',
                sourceType: 'work_schedule',
                ownerType: 'work',
                ownerId: 'w-1',
                ownerLink: '/works/w-1/generator/schedule',
                ...over,
            });
        const ACTOR = { userId: 'user-1' };

        it('runs, pauses and resumes a content update through the Work and records it there', async () => {
            const active = update();
            const paused = update({ status: 'paused', enabled: false });
            const { service, schedules, workSchedules, activityLog } = build([active]);

            const result = await service.runNow(CTX, active.id);
            expect(workSchedules.runUpdate).toHaveBeenCalledWith('w-1', ACTOR);
            expect(result).toEqual({
                kind: 'work-update',
                scheduleId: active.id,
                workId: 'w-1',
                ownerLink: '/works/w-1/generator/schedule',
                nextRunAt: active.nextRunAt,
            });
            expect(activityLog.log).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    actionType: ActivityActionType.SCHEDULE_EXECUTED,
                    workId: 'w-1',
                }),
            );

            schedules.findOne.mockResolvedValueOnce(active).mockResolvedValueOnce(paused);
            expect((await service.pause(CTX, active.id)).status).toBe('paused');
            expect(workSchedules.pauseUpdates).toHaveBeenCalledWith('w-1', ACTOR);

            schedules.findOne.mockResolvedValueOnce(paused).mockResolvedValueOnce(active);
            expect((await service.resume(CTX, active.id)).status).toBe('active');
            expect(workSchedules.resumeUpdates).toHaveBeenCalledWith('w-1', ACTOR);
        });

        it('answers and records why an update did not start', async () => {
            const active = update();
            const { service, workSchedules, activityLog } = build([active]);
            workSchedules.runUpdate.mockResolvedValue({
                reason: 'plan',
                record: 'Entitlement check failed',
                message: 'Not started: the plan does not cover this schedule. It is paused now.',
            });

            expect(await service.runNow(CTX, active.id)).toEqual({
                kind: 'work-update',
                scheduleId: active.id,
                workId: 'w-1',
                ownerLink: '/works/w-1/generator/schedule',
                nextRunAt: null,
                skipped: 'plan',
            });
            expect(activityLog.log).toHaveBeenCalledTimes(1);
            expect(activityLog.log).toHaveBeenCalledWith(
                expect.objectContaining({
                    actionType: ActivityActionType.SCHEDULE_EXECUTED,
                    action: 'schedule.not_started',
                    status: ActivityStatus.CANCELLED,
                    details: expect.objectContaining({ reason: 'plan' }),
                }),
            );
        });

        it('syncs the data of a Work now and hands on what the sync answered', async () => {
            const sync = view({
                id: 'data_sync:w-1',
                sourceType: 'data_sync',
                ownerType: 'work',
                ownerId: 'w-1',
                ownerLink: '/works/w-1',
            });
            const { service, workSchedules, activityLog } = build([sync]);
            await expect(service.runNow(CTX, sync.id)).resolves.toEqual({
                kind: 'data-sync',
                scheduleId: sync.id,
                workId: 'w-1',
                ownerLink: '/works/w-1',
                outcome: 'skipped',
                reason: 'retry-backoff',
            });
            expect(workSchedules.syncData).toHaveBeenCalledWith('w-1', ACTOR);
            // The sync writes its own entry.
            expect(activityLog.log).not.toHaveBeenCalled();
        });

        it('does nothing for a person who may only look at the Work', async () => {
            const row = update();
            row.controls = buildScheduleControls({ ...row, workReadOnly: true });
            const { service, workSchedules } = build([row]);
            for (const attempt of [service.runNow(CTX, row.id), service.pause(CTX, row.id)]) {
                const error = await attempt.catch((err) => err);
                expect(error.getResponse()).toMatchObject({ reasonKey: 'workReadOnly' });
            }
            expect(workSchedules.runUpdate).not.toHaveBeenCalled();
            expect(workSchedules.pauseUpdates).not.toHaveBeenCalled();
        });
    });

    describe('pause and resume', () => {
        it('recurring Task: pause and resume delegate to the Task domain and log activity', async () => {
            const row = view({});
            const { service, tasks, schedules, activityLog } = build([row]);
            const paused = view({
                status: 'paused',
                pausedAt: '2026-09-14T10:00:00.000Z',
                enabled: false,
            });
            schedules.findOne.mockResolvedValueOnce(row).mockResolvedValueOnce(paused);

            const after = await service.pause(CTX, row.id);
            expect(tasks.pauseRecurrence).toHaveBeenCalledWith('user-1', 'task-1', SCOPE);
            expect(after.status).toBe('paused');
            expect(activityLog.log).toHaveBeenCalledWith(
                expect.objectContaining({
                    actionType: ActivityActionType.SCHEDULE_PAUSED,
                    details: expect.objectContaining({
                        scheduleId: row.id,
                        control: 'pause',
                        before: { status: 'active' },
                        after: { status: 'paused' },
                    }),
                }),
            );

            const pausedRow = view({ status: 'paused', pausedAt: '2026-09-14T10:00:00.000Z' });
            const second = build([pausedRow]);
            await second.service.resume(CTX, pausedRow.id);
            expect(second.tasks.resumeRecurrence).toHaveBeenCalledWith('user-1', 'task-1', SCOPE);
        });

        it('pausing an already-paused row and resuming an active row are no-ops', async () => {
            const pausedRow = view({ status: 'paused', pausedAt: '2026-09-14T10:00:00.000Z' });
            const activeRow = view({ id: 'recurring_task:task-2', ownerId: 'task-2' });
            const { service, tasks, activityLog } = build([pausedRow, activeRow]);
            await expect(service.pause(CTX, pausedRow.id)).resolves.toBe(pausedRow);
            await expect(service.resume(CTX, activeRow.id)).resolves.toBe(activeRow);
            expect(tasks.pauseRecurrence).not.toHaveBeenCalled();
            expect(tasks.resumeRecurrence).not.toHaveBeenCalled();
            expect(activityLog.log).not.toHaveBeenCalled();
        });

        it('heartbeat pause goes to the Agent heartbeat pause, never the Agent pause', async () => {
            const row = view({
                id: 'agent_heartbeat:agent-1',
                sourceType: 'agent_heartbeat',
                ownerId: 'agent-1',
            });
            const { service, agents } = build([row]);
            await service.pause(CTX, row.id);
            expect(agents.pauseHeartbeat).toHaveBeenCalledWith('user-1', 'agent-1', SCOPE);
            expect(agents).not.toHaveProperty('pause');
        });

        it('Mission tick pause is refused until the whole-Mission pause is acknowledged', async () => {
            const row = view({
                id: 'mission_tick:mission-1',
                sourceType: 'mission_tick',
                ownerType: 'mission',
                ownerId: 'mission-1',
            });
            const { service, missions } = build([row]);
            const error = await service.pause(CTX, row.id).catch((err) => err);
            expect(error).toBeInstanceOf(ConflictException);
            expect(error.getResponse()).toMatchObject({ code: 'MISSION_PAUSE_NOT_ACKNOWLEDGED' });
            expect(missions.pause).not.toHaveBeenCalled();

            await service.pause(CTX, row.id, { acknowledgeMissionPause: true });
            expect(missions.pause).toHaveBeenCalledWith('user-1', 'mission-1', SCOPE);
        });

        it('inbound Trigger pause and resume use the trigger scope shape', async () => {
            const active = view({
                id: 'inbound_trigger:t-1',
                sourceType: 'inbound_trigger',
                ownerId: 'agent-7',
            });
            const paused = view({
                id: 'inbound_trigger:t-2',
                sourceType: 'inbound_trigger',
                ownerId: 't-2',
                status: 'paused',
            });
            const { service, inboundTriggers } = build([active, paused]);
            await service.pause(CTX, active.id);
            // The trigger id comes from the synthetic id, not from ownerId
            // (which is the target Agent when one is set).
            expect(inboundTriggers.pause).toHaveBeenCalledWith(
                { userId: 'user-1', organizationId: 'org-1' },
                't-1',
            );
            await service.resume(CTX, paused.id);
            expect(inboundTriggers.resume).toHaveBeenCalledWith(
                { userId: 'user-1', organizationId: 'org-1' },
                't-2',
            );
        });
    });
});
