import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import type { ActivityLog } from '../entities/activity-log.entity';
import { ActivityLogService } from './activity-log.service';
import { agentActivitySummary, storedAgentName } from './agent-activity-summary';

const AGENT_ID = '5f0c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}/;

function build(found: { id: string; name: string }[], rows: Partial<ActivityLog>[] = []) {
    const repo = {
        create: jest.fn(async (entry) => ({ id: 'row-1', ...entry })),
        findByUserId: jest.fn(async () => ({ activities: rows, total: rows.length })),
        findByIdAndUserId: jest.fn(async () => rows[0] ?? null),
    };
    const agents = { findManyByIdsForUser: jest.fn(async () => found) };
    const service = new ActivityLogService(
        repo as never,
        {} as never,
        {} as never,
        undefined,
        agents as never,
    );
    return { service, repo, agents };
}

const entry = (actionType: ActivityActionType) => ({
    userId: 'user-1',
    actionType,
    action: actionType,
    status: ActivityStatus.COMPLETED,
    details: { resourceType: 'agent', resourceId: AGENT_ID },
});

describe('agentActivitySummary', () => {
    it.each([
        [ActivityActionType.AGENT_UPDATED, 'Agent Market Scout: settings changed'],
        [ActivityActionType.AGENT_EXPORTED, 'Agent Market Scout: exported'],
        [ActivityActionType.AGENT_PAUSED, 'Agent Market Scout: paused'],
        // A type without words of its own reads as words, never as its code.
        [ActivityActionType.AGENT_HEARTBEAT_STARTED, 'Agent Market Scout: heartbeat started'],
    ])('says what %s means', (actionType, summary) => {
        expect(agentActivitySummary(actionType, 'Market Scout')).toBe(summary);
    });

    it('says "An Agent" where the name is not known', () => {
        expect(agentActivitySummary(ActivityActionType.AGENT_DELETED, null)).toBe(
            'An Agent: deleted',
        );
    });
});

describe('a record written without a summary', () => {
    it('gets one with the name of the Agent and without its id', async () => {
        const { service, repo } = build([{ id: AGENT_ID, name: 'Market Scout' }]);

        await service.log(entry(ActivityActionType.AGENT_PAUSED));

        const [written] = repo.create.mock.calls[0];
        expect(written.summary).toBe('Agent Market Scout: paused');
        expect(written.summary).not.toMatch(UUID);
        expect(written.details.resourceId).toBe(AGENT_ID);
        expect(written.actorLabel).toBe('Market Scout');
    });

    it('keeps the name in its details when a person is the actor', async () => {
        const { service, repo } = build([{ id: AGENT_ID, name: 'Market Scout' }]);

        await service.log(entry(ActivityActionType.SCHEDULE_PAUSED));

        const [written] = repo.create.mock.calls[0];
        expect(written.summary).toBe('Agent Market Scout: schedule paused');
        expect(written.details.agentName).toBe('Market Scout');
        expect(written.actorKind).toBe('user');
    });

    it('is written without a name when the Agent is gone', async () => {
        const { service, repo } = build([]);

        await service.log(entry(ActivityActionType.AGENT_RUN_CANCELLED));

        expect(repo.create.mock.calls[0][0].summary).toBe('An Agent: run cancelled');
    });
});

describe('the name of the Agent on the records of the Log', () => {
    const old = {
        id: 'a',
        actionType: ActivityActionType.AGENT_EXPORTED,
        summary: `Agent ${AGENT_ID} — agent_exported`,
        details: { resourceType: 'agent', resourceId: AGENT_ID },
    };

    it('is the one of today for a record that kept none', async () => {
        const { service } = build([{ id: AGENT_ID, name: 'Market Scout' }], [old]);

        const { activities } = await service.findAll({ userId: 'user-1' });

        expect(activities[0]).toEqual({ ...old, agentName: 'Market Scout' });
        expect(old).not.toHaveProperty('agentName');
    });

    it('is the one of then for a record that kept it, without a read', async () => {
        const row = { ...old, actorAgentId: AGENT_ID, actorLabel: 'Old Scout' };
        const { service, agents } = build([{ id: AGENT_ID, name: 'New Scout' }], [row]);

        const named = await service.findByIdAndUserId('a', 'user-1');

        expect(named?.agentName).toBe('Old Scout');
        expect(agents.findManyByIdsForUser).not.toHaveBeenCalled();
        expect(storedAgentName({ details: { agentName: 'Kept' } })).toBe('Kept');
    });

    it('is left out for a record about something else', async () => {
        const row = { id: 'b', summary: 'Signed in', details: null };
        const { service, agents } = build([], [row as never]);

        const { activities } = await service.findAll({ userId: 'user-1' });

        expect(activities[0]).toBe(row);
        expect(agents.findManyByIdsForUser).not.toHaveBeenCalled();
    });
});
