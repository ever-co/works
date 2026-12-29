import { NotFoundException } from '@nestjs/common';
import { AgentScope, AgentStatus, type Agent } from '../../entities/agent.entity';
import { AgentsService } from '../agents.service';

const SCOPE = { tenantId: 'tenant-1', organizationId: 'organization-1' };

const AGENT = {
    id: '11111111-1111-4111-8111-111111111111',
    userId: 'owner',
    scope: AgentScope.TENANT,
    name: 'Scout',
    slug: 'scout',
    status: AgentStatus.ACTIVE,
    ...SCOPE,
} as Agent;

function makeService(found: { own: Agent | null; shared: Agent | null }) {
    const agents = {
        findByIdAndUser: jest.fn().mockResolvedValue(found.own),
        findVisibleNotOwned: jest.fn().mockResolvedValue(found.shared),
    };
    const accessPolicy = { contextFor: jest.fn().mockResolvedValue({}) };
    const u = undefined;
    return new AgentsService(
        agents as never,
        {} as never,
        {} as never,
        u,
        u,
        u,
        u,
        u,
        u,
        u,
        u,
        accessPolicy as never,
    );
}

/** The page of an Agent leaves out what the other routes refuse to everybody but its owner. */
describe('AgentsService.getReadable: who can manage the Agent', () => {
    it('says yes to the owner', async () => {
        const service = makeService({ own: AGENT, shared: null });
        const read = await service.getReadable('owner', AGENT.id, SCOPE);
        expect(read).toMatchObject({ id: AGENT.id, viewerCanManage: true });
    });

    it('says no to a colleague the Agent is shared with', async () => {
        const service = makeService({ own: null, shared: AGENT });
        const read = await service.getReadable('colleague', AGENT.id, SCOPE);
        expect(read).toMatchObject({ id: AGENT.id, viewerCanManage: false });
    });

    it('stays not found once it is shared no longer', async () => {
        const service = makeService({ own: null, shared: null });
        const read = service.getReadable('colleague', AGENT.id, SCOPE);
        await expect(read).rejects.toBeInstanceOf(NotFoundException);
    });
});
