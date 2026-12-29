import { NotFoundException } from '@nestjs/common';
import { ActivityActionType, ActivityStatus } from '@src/entities/activity-log.types';
import { MISSION_ACTIVITY_ACTION_TYPES } from '../mission-activity';
import { MissionsService } from '../missions.service';

/** `MissionsService.listActivity`: the owner gate, and what a stored record gives away. */
describe('MissionsService.listActivity', () => {
    const USER = 'u1';
    const MISSION = '33333333-3333-4333-8333-333333333333';
    const AT = new Date('2026-12-21T09:00:00.000Z');

    function build(mission: { id: string } | null) {
        const missions = { findOne: jest.fn().mockResolvedValue(mission) };
        const activityLog = {
            findMissionEvents: jest.fn().mockResolvedValue({
                activities: [
                    {
                        id: 'a1',
                        userId: USER,
                        actionType: ActivityActionType.MISSION_TICK,
                        status: ActivityStatus.COMPLETED,
                        summary: 'Mission "Cats" ticked (spawned)',
                        ipAddress: '203.0.113.7',
                        details: {
                            missionId: MISSION,
                            outcome: 'spawned',
                            trigger: 'schedule',
                            ideasCreated: 3,
                            cap: null,
                            internal: 'not for the page',
                        },
                        createdAt: AT,
                    },
                ],
                total: 40,
            }),
        };
        const service = new (
            MissionsService as unknown as new (...args: unknown[]) => MissionsService
        )(missions, {}, undefined, undefined, undefined, undefined, undefined, activityLog);
        return { service, activityLog };
    }

    it('answers one page with only the fields the page draws', async () => {
        const { service, activityLog } = build({ id: MISSION });

        await expect(service.listActivity(USER, MISSION, { offset: 25 })).resolves.toEqual({
            data: [
                {
                    id: 'a1',
                    actionType: ActivityActionType.MISSION_TICK,
                    status: ActivityStatus.COMPLETED,
                    createdAt: AT,
                    details: { outcome: 'spawned', trigger: 'schedule', ideasCreated: 3 },
                },
            ],
            meta: { total: 40 },
        });
        expect(activityLog.findMissionEvents).toHaveBeenCalledWith({
            userId: USER,
            missionId: MISSION,
            actionTypes: MISSION_ACTIVITY_ACTION_TYPES,
            limit: 25,
            offset: 25,
        });
    });

    it('reads at most 100 events at once', async () => {
        const { service, activityLog } = build({ id: MISSION });

        await service.listActivity(USER, MISSION, { limit: 101 });

        expect(activityLog.findMissionEvents).toHaveBeenCalledWith(
            expect.objectContaining({ limit: 100 }),
        );
    });

    it('reads nothing for a Mission that is not the caller’s', async () => {
        const { service, activityLog } = build(null);

        await expect(service.listActivity(USER, MISSION)).rejects.toBeInstanceOf(NotFoundException);
        expect(activityLog.findMissionEvents).not.toHaveBeenCalled();
    });
});
