// Short-circuit the transitive `@ever-works/agent/*` import chain, as
// `agents.controller.environment.spec.ts` does.
jest.mock('@ever-works/agent/agents', () => ({
    __esModule: true,
    AGENT_HEARTBEAT_TRIGGER: 'AGENT_HEARTBEAT_TRIGGER',
    AGENT_RUN_CANCELLER: 'AGENT_RUN_CANCELLER',
    AGENT_FILE_NAMES: ['SOUL.md', 'AGENTS.md', 'HEARTBEAT.md', 'TOOLS.md', 'agent.yml'],
    AgentScope: { TENANT: 'tenant', MISSION: 'mission', IDEA: 'idea', WORK: 'work' },
    AgentStatus: { DRAFT: 'draft', ACTIVE: 'active', PAUSED: 'paused' },
    AgentIdleBehavior: { PROPOSE: 'propose', SLEEP: 'sleep' },
    AgentAvatarMode: { INITIALS: 'initials', ICON: 'icon', IMAGE: 'image' },
}));
jest.mock('@ever-works/agent/tasks-domain', () => ({
    __esModule: true,
    AGENT_TASK_EXECUTE_DISPATCHER: 'AGENT_TASK_EXECUTE_DISPATCHER',
}));
jest.mock('@ever-works/agent/activity-log', () => ({
    __esModule: true,
    ActivityActionType: {},
    ActivityStatus: { COMPLETED: 'completed' },
}));

import { AgentsController } from './agents.controller';

describe('AgentsController: counted scorecard metrics', () => {
    const auth = { userId: 'user-1' } as never;
    const stored = { id: 'agent-1', scorecard: [{ key: 'runs', current: null }] };
    const counted = { id: 'agent-1', scorecard: [{ key: 'runs', current: 4 }] };
    const service = {
        list: jest.fn(async () => ({ rows: [stored], total: 1 })),
        getReadable: jest.fn(async () => stored),
        update: jest.fn(async () => stored),
    };
    const withCounts = jest.fn(async () => [counted]);

    function build(scorecards?: { withCounts: jest.Mock }): AgentsController {
        const unused = Array.from({ length: 18 }, () => undefined);
        const deps = [service, ...unused, scorecards];
        return new AgentsController(
            ...(deps as unknown as ConstructorParameters<typeof AgentsController>),
        );
    }

    beforeEach(() => jest.clearAllMocks());

    it('are counted in every answer that carries the scorecard', async () => {
        const controller = build({ withCounts });

        await expect(controller.getOne(auth, 'agent-1', 'Asia/Tokyo')).resolves.toBe(counted);
        await expect(controller.update(auth, 'agent-1', {} as never, 'Asia/Tokyo')).resolves.toBe(
            counted,
        );
        const page = await controller.list(auth, { browserTz: 'Asia/Tokyo' } as never);

        expect(page.data).toEqual([counted]);
        expect(withCounts.mock.calls).toEqual(
            Array.from({ length: 3 }, () => ['user-1', [stored], 'Asia/Tokyo']),
        );
    });

    it('stay as stored where nothing can count them', async () => {
        await expect(build().getOne(auth, 'agent-1')).resolves.toBe(stored);
    });
});
