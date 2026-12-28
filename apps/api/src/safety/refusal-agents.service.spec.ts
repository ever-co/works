import type { RailRefusalDto, RailRefusalGroupDto } from '@ever-works/contracts';
import { RefusalAgentsService } from './refusal-agents.service';

const reader = { userId: 'rosa', tenantId: 'tenant-1', organizationId: 'org-1' };

function stop(agentId: string | null): RailRefusalDto {
    return { id: `stop-of-${agentId}`, agentId } as RailRefusalDto;
}

function build(readable: string[] = []) {
    const stored = [
        { id: 'own', name: 'Researcher', userId: 'rosa' },
        { id: 'foreign', name: 'Bookkeeper', userId: 'leo' },
    ];
    const agents = {
        findNamesByIds: jest.fn(async (ids: string[]) =>
            stored.filter((agent) => ids.includes(agent.id)),
        ),
    };
    const access = {
        visibleNotOwnedAmong: jest.fn(async ({ ids }: { ids: string[] }) => {
            return new Set(ids.filter((id) => readable.includes(id)));
        }),
    };
    const service = new RefusalAgentsService(agents as never, access as never);
    return { service, agents, access };
}

describe('RefusalAgentsService', () => {
    it('names the Agent of every stop and of every busy day with one read', async () => {
        const { service, agents, access } = build();
        const day = { collapseKey: 'day', agentId: 'own' } as RailRefusalGroupDto;
        const log = { items: [stop('own'), stop(null)], groups: [day], nextCursor: null, total: 9 };

        const named = await service.nameInLog(log, reader);

        expect(named.items[0]).toMatchObject({ agentName: 'Researcher', canOpenAgent: true });
        expect(named.items[1]).toEqual(stop(null));
        expect(named.groups[0]).toMatchObject({ agentName: 'Researcher', canOpenAgent: true });
        expect(named.total).toBe(9);
        expect(agents.findNamesByIds).toHaveBeenCalledTimes(1);
        expect(access.visibleNotOwnedAmong).toHaveBeenCalledWith(
            expect.objectContaining({ ids: [] }),
        );
    });

    it('tells a deleted Agent from one the person may not open', async () => {
        const { service } = build();

        const [deleted, foreign] = await service.nameInStops(
            [stop('deleted'), stop('foreign')],
            reader,
        );

        expect(deleted).toMatchObject({ agentName: null, canOpenAgent: false });
        expect(foreign).toMatchObject({ agentName: 'Bookkeeper', canOpenAgent: false });
    });

    it("lets the person open a colleague's Agent that is shared with them", async () => {
        const { service, access } = build(['foreign']);
        const [foreign] = await service.nameInStops([stop('foreign'), stop('own')], reader);
        expect(foreign).toMatchObject({ agentName: 'Bookkeeper', canOpenAgent: true });
        expect(access.visibleNotOwnedAmong).toHaveBeenCalledTimes(1);
        expect(access.visibleNotOwnedAmong).toHaveBeenCalledWith({
            aggregate: 'agent',
            userId: 'rosa',
            ids: ['foreign'],
            scope: { tenantId: 'tenant-1', organizationId: 'org-1' },
        });
    });

    it('still answers with the log when the names can not be read', async () => {
        const { service, agents } = build();
        agents.findNamesByIds.mockRejectedValue(new Error('no answer'));
        const stops = [stop('own')];
        await expect(service.nameInStops(stops, reader)).resolves.toEqual(stops);
    });
});
