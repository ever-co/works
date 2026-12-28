import { taskMoverOf } from '../task-mover';

describe('taskMoverOf', () => {
    it('names the person or the Agent whose move it is', () => {
        expect(taskMoverOf({ actorUserId: 'greta' })).toEqual({ actorUserId: 'greta' });
        expect(
            taskMoverOf({ actorType: 'agent', actorAgentId: 'critic', actorUserId: 'greta' }),
        ).toEqual({ actorAgentId: 'critic' });
        expect(taskMoverOf({ actorType: 'agent', actorUserId: 'greta' })).toEqual({
            isByAgent: true,
        });
    });

    it.each([
        ['a rule or the platform calls the state machine itself', {}],
        ['another system synced it for nobody', { actorUserId: null }],
        ['a Task gets its status back after a block', { automaticRestore: true }],
        ['its pull request was merged', { actorType: 'agent', livePullRequestHeadSha: null }],
        ['a linked pull request was merged', { byPlatform: true, actorUserId: 'greta' }],
    ] as const)('names nobody when %s', (_when, options) => {
        expect(taskMoverOf(options)).toEqual({ isAutomatic: true });
    });
});
