jest.mock('@ever-works/agent/agents', () => ({
    __esModule: true,
    AgentsService: class {},
    AgentPromptPreviewService: class {},
}));
jest.mock('../scope', () => ({ ScopeContextService: class {} }));

import { NotFoundException } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { AgentPromptPreviewController } from './agent-prompt-preview.controller';

const AGENT_ID = '0d5b7c0e-6a0e-4c3c-9f39-2f5a5f1b7c11';
const SARA = { userId: 'sara' } as AuthenticatedUser;
const PREVIEW = { systemMessage: 'You write a newsletter.', inputCostUsd: null };

function setUp() {
    const agents = { getOne: jest.fn().mockResolvedValue({ id: AGENT_ID }) };
    const previews = { preview: jest.fn().mockResolvedValue(PREVIEW) };
    const scope = { organizationId: 'org-1' };
    const controller = new AgentPromptPreviewController(
        agents as never,
        previews as never,
        { getScope: () => scope } as never,
    );
    return { controller, agents, previews, scope };
}

describe('POST /api/agents/:id/dry-run', () => {
    it('answers what run-now would send', async () => {
        const { controller, agents, previews, scope } = setUp();

        await expect(controller.dryRun(SARA, AGENT_ID)).resolves.toBe(PREVIEW);

        expect(agents.getOne).toHaveBeenCalledWith('sara', AGENT_ID, scope);
        expect(previews.preview).toHaveBeenCalledWith(AGENT_ID, 'sara');
    });

    it('answers 404 for the Agent of somebody else, before anything is read', async () => {
        const { controller, agents, previews } = setUp();
        agents.getOne.mockRejectedValue(new NotFoundException());

        await expect(controller.dryRun(SARA, AGENT_ID)).rejects.toBeInstanceOf(NotFoundException);

        expect(previews.preview).not.toHaveBeenCalled();
    });

    it('answers 404 when the Agent is gone in the meantime', async () => {
        const { controller, previews } = setUp();
        previews.preview.mockResolvedValue(null);

        await expect(controller.dryRun(SARA, AGENT_ID)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('allows 30 previews a minute', () => {
        const handler = AgentPromptPreviewController.prototype.dryRun;

        expect(Reflect.getMetadata('THROTTLER:LIMITlong', handler)).toBe(30);
        expect(Reflect.getMetadata('THROTTLER:TTLlong', handler)).toBe(60_000);
    });
});
