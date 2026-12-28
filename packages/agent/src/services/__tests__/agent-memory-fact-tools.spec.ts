import { ConflictException } from '@nestjs/common';
import { buildMemoryFactTools } from '../agent-memory-fact-tools';

const AGENT = { id: 'agent-1', userId: 'user-1', tenantId: 'tenant-1', organizationId: 'org-1' };

describe('remember_fact', () => {
    let service: { create: jest.Mock };
    const remember = (args: unknown) => {
        const [tool] = buildMemoryFactTools({ agent: AGENT, service, runId: 'run-1' });
        return tool.invoke(args);
    };

    beforeEach(() => {
        service = { create: jest.fn().mockResolvedValue({ id: 'fact-1', status: 'proposed' }) };
    });

    it('proposes a fact in the workspace of the Agent, for a person to accept', async () => {
        const answer = await remember({ fact: 'Our invoices are always in euros' });

        expect(service.create).toHaveBeenCalledWith(
            {
                userId: 'user-1',
                ownership: { tenantId: 'tenant-1', organizationId: 'org-1' },
            },
            {
                body: 'Our invoices are always in euros',
                origin: 'agent',
                scope: 'workspace',
                agentId: null,
                sourceRunId: 'run-1',
                sourceAgentId: 'agent-1',
            },
        );
        expect(answer).toMatchObject({ proposed: true, id: 'fact-1' });
    });

    it('limits the fact to the Agent when it asks for that', async () => {
        await remember({ fact: 'I send the report on Mondays', only_for_me: true });

        expect(service.create.mock.calls[0][1]).toMatchObject({
            scope: 'agent',
            agentId: 'agent-1',
        });
    });

    it('answers with the reason when the fact is refused', async () => {
        service.create.mockRejectedValue(
            new ConflictException({ code: 'memory_fact_duplicate', message: 'for the page' }),
        );

        expect(await remember({ fact: 'Known already' })).toEqual({
            error: 'This fact is already known or already waits for a person.',
        });
    });

    it('never saves a secret', async () => {
        const answer = await remember({ fact: `The key is ghp_${'a'.repeat(36)}` });

        expect(answer).toEqual({ error: expect.stringContaining('secret') });
        expect(service.create).not.toHaveBeenCalled();
    });

    it('never throws and never repeats an internal error', async () => {
        service.create.mockRejectedValue(new Error('connection string'));

        expect(await remember({ fact: 'A fact' })).toEqual({
            error: 'The fact could not be saved.',
        });
    });
});
