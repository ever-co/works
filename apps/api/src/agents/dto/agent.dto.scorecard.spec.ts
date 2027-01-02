import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

// Same barrel stubs as `agent.dto.budget.spec.ts`, plus the sources under test.
jest.mock('@ever-works/agent/agents', () => ({
    AGENT_GUARDRAIL_MODES: ['off', 'warn', 'block'],
    AgentAvatarMode: { INITIALS: 'initials', ICON: 'icon', IMAGE: 'image' },
    AgentIdleBehavior: { PROPOSE: 'propose', IDLE: 'idle' },
    AgentScope: { TENANT: 'tenant', MISSION: 'mission', IDEA: 'idea', WORK: 'work' },
    AgentStatus: { DRAFT: 'draft', ACTIVE: 'active', PAUSED: 'paused' },
    SCORECARD_SOURCES: ['runs-completed', 'tasks-done', 'prs-merged'],
}));
jest.mock('@ever-works/agent/agent-approvals', () => ({
    AGENT_ACTION_PROPOSAL_ACTION_TYPES: ['commit', 'pull-request'],
}));
jest.mock('@ever-works/agent/validation', () => ({
    MergePolicyDto: jest.fn(),
}));

import { UpdateAgentDto } from './agent.dto';

const MERGED = { key: 'prs-merged', label: 'Merged', target: 10, period: 'monthly' };

/** Same options as the API's global ValidationPipe (`main.ts`). */
function errorsFor(metric: Record<string, unknown>) {
    const dto = plainToInstance(UpdateAgentDto, { scorecard: [metric] });
    return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('UpdateAgentDto scorecard', () => {
    it.each([{}, { current: null }, { current: 9 }])(
        'takes a counted metric with %j, as it was read',
        async (sent) => {
            expect(await errorsFor({ ...MERGED, ...sent, countedFrom: 'prs-merged' })).toEqual([]);
        },
    );

    it('takes a typed metric as before', async () => {
        expect(await errorsFor({ ...MERGED, current: 3 })).toEqual([]);
        expect(await errorsFor({ ...MERGED, current: 3, countedFrom: null })).toEqual([]);
    });

    it.each([
        ['a typed metric without its number', {}],
        ['a typed metric with null', { current: null, countedFrom: null }],
        ['a source that does not exist', { current: 3, countedFrom: 'commits' }],
        ['a number that is text', { current: '9', countedFrom: 'prs-merged' }],
    ])('refuses %s', async (_case, sent) => {
        expect(await errorsFor({ ...MERGED, ...sent })).toHaveLength(1);
    });
});
