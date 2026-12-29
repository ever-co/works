import { BadRequestException } from '@nestjs/common';
import { Agent, AgentScope, AgentStatus } from '../../entities/agent.entity';
import { ActivityActionType } from '../../entities/activity-log.types';
import { AgentsService } from '../agents.service';

const AGENT_ID = '11111111-1111-4111-8111-111111111111';

/** An Agent's own time limit: saved, refused outside its range, shown in the activity log. */
describe('AgentsService: the time limit of an Agent', () => {
    let row: Agent;
    let updateById: jest.Mock;
    let log: jest.Mock;
    let service: AgentsService;

    beforeEach(() => {
        row = {
            id: AGENT_ID,
            userId: 'u1',
            scope: AgentScope.TENANT,
            name: 'Scout',
            slug: 'scout',
            status: AgentStatus.ACTIVE,
            tenantId: 't1',
            organizationId: 'o1',
            maxRunDurationSeconds: null,
        } as Agent;
        updateById = jest.fn(async (_id: string, patch: Partial<Agent>) => {
            row = { ...row, ...patch } as Agent;
        });
        log = jest.fn().mockResolvedValue({});
        const readRow = jest.fn(async () => ({ ...row }));
        const agents = { findByIdAndUser: readRow, findById: readRow, updateById };
        const notUsed: undefined[] = Array(9).fill(undefined);
        const dependencies = [agents, {}, {}, ...notUsed, { log }];
        service = new (AgentsService as unknown as new (...args: unknown[]) => AgentsService)(
            ...dependencies,
        );
    });

    it('saves it, answers it with the defaults beside it, and logs who changed what', async () => {
        const dto = await service.update('u1', AGENT_ID, { maxRunDurationSeconds: 7200 });

        expect(dto.maxRunDurationSeconds).toBe(7200);
        expect(dto.runTimeLimitDefaults).toEqual({ scheduledSeconds: 1800, taskSeconds: 3600 });
        expect(log).toHaveBeenCalledTimes(1);
        const entry = log.mock.calls[0][0];
        expect(entry.actionType).toBe(ActivityActionType.AGENT_UPDATED);
        expect(entry.userId).toBe('u1');
        expect(entry.details).toMatchObject({
            changedFields: ['maxRunDurationSeconds'],
            from: null,
            to: 7200,
            resourceId: AGENT_ID,
        });
    });

    it('goes back to the default with null', async () => {
        row.maxRunDurationSeconds = 7200;

        const dto = await service.update('u1', AGENT_ID, { maxRunDurationSeconds: null });

        expect(dto.maxRunDurationSeconds).toBeNull();
        expect(log.mock.calls[0][0].details).toMatchObject({ from: 7200, to: null });
    });

    it('logs nothing when the same limit is saved again, or another field changes', async () => {
        row.maxRunDurationSeconds = 7200;

        await service.update('u1', AGENT_ID, { maxRunDurationSeconds: 7200 });
        await service.update('u1', AGENT_ID, { title: 'Researcher' });

        expect(log).not.toHaveBeenCalled();
        expect(updateById.mock.calls[1][1]).not.toHaveProperty('maxRunDurationSeconds');
    });

    it.each([59, 14_401, 90.5, Number.NaN])('refuses %p', async (maxRunDurationSeconds) => {
        await expect(
            service.update('u1', AGENT_ID, { maxRunDurationSeconds }),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(updateById).not.toHaveBeenCalled();
    });
});
