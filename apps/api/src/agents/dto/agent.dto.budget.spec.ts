import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

// Same barrel stubs as `agent.dto.init-script.spec.ts`: the `capCents`
// rules under test use nothing from them, so the validation is real.
jest.mock('@ever-works/agent/agents', () => ({
    AGENT_GUARDRAIL_MODES: ['off', 'warn', 'block'],
    AgentAvatarMode: { INITIALS: 'initials', ICON: 'icon', IMAGE: 'image' },
    AgentIdleBehavior: { PROPOSE: 'propose', IDLE: 'idle' },
    AgentScope: { TENANT: 'tenant', MISSION: 'mission', IDEA: 'idea', WORK: 'work' },
    AgentStatus: { DRAFT: 'draft', ACTIVE: 'active', PAUSED: 'paused' },
}));
jest.mock('@ever-works/agent/agent-approvals', () => ({
    AGENT_ACTION_PROPOSAL_ACTION_TYPES: ['commit', 'pull-request'],
}));
jest.mock('@ever-works/agent/validation', () => ({
    MergePolicyDto: class MergePolicyDto {},
}));

import { AGENT_BUDGET_CAP_CENTS_MAX } from '@ever-works/contracts';
import { UpdateAgentBudgetDto } from './agent.dto';

/** Same options as the API's global ValidationPipe (`main.ts`). */
async function errorsFor(body: Record<string, unknown>) {
    const dto = plainToInstance(UpdateAgentBudgetDto, body);
    return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('UpdateAgentBudgetDto', () => {
    it.each([0, 1, 5000, AGENT_BUDGET_CAP_CENTS_MAX])(
        'accepts a cap of %p cents',
        async (capCents) => {
            expect(await errorsFor({ capCents })).toEqual([]);
        },
    );

    it('accepts null, which removes the cap', async () => {
        expect(await errorsFor({ capCents: null })).toEqual([]);
    });

    it.each([
        ['a negative cap', -1],
        ['a fraction of a cent', 12.5],
        ['a cap past the column', AGENT_BUDGET_CAP_CENTS_MAX + 1],
        ['a string', '5000'],
        ['a boolean', true],
    ])('refuses %s', async (_label, capCents) => {
        const errors = await errorsFor({ capCents });
        expect(errors.map((error) => error.property)).toEqual(['capCents']);
    });

    it('refuses an empty body instead of reading it as no cap', async () => {
        const errors = await errorsFor({});
        expect(errors.map((error) => error.property)).toEqual(['capCents']);
    });

    it('refuses a field it does not declare', async () => {
        const errors = await errorsFor({ capCents: 100, allowOverage: true });
        expect(errors.map((error) => error.property)).toEqual(['allowOverage']);
    });
});
