import { Logger } from '@nestjs/common';
import { ActivityActionType, type CreateActivityLogDto } from '../../entities/activity-log.types';
import type { AutonomyGrant } from '../../entities/autonomy-grant.entity';
import { AutonomyGrantService } from '../autonomy-grant.service';
import type { UpsertAutonomyGrantInput } from '../autonomy-grant.repository';

const OWNER = 'owner-1';
const WORKSPACE = 'workspace-1';
const AGENT = '7a1f0c2e-6a55-4a5e-9f0a-0d7f5e2b9c11';
const HUMAN = { userId: OWNER, isHuman: true as const };

type StoredRow = Pick<AutonomyGrant, 'id' | 'scopeType' | 'scopeId' | 'category' | 'rung'>;

function setup(rows: StoredRow[], log: jest.Mock = jest.fn().mockResolvedValue({})) {
    const repository = {
        findForScopes: jest.fn(async () => [...rows]),
        findById: jest.fn(async (_userId: string, id: string) => {
            return rows.find((row) => row.id === id) ?? null;
        }),
        upsert: jest.fn(async (input: UpsertAutonomyGrantInput) => {
            rows.push({ ...input, id: `row-${rows.length + 1}` });
        }),
        deleteById: jest.fn(async (_userId: string, id: string) => {
            const index = rows.findIndex((row) => row.id === id);
            return index < 0 ? null : rows.splice(index, 1)[0];
        }),
    };
    const agents = {
        findManyByIdsForUser: jest.fn().mockResolvedValue([{ id: AGENT, name: 'Scout' }]),
    };
    const service = new AutonomyGrantService(
        repository as never,
        { log } as never,
        agents as never,
    );
    const written = () => log.mock.calls.map(([entry]) => entry as CreateActivityLogDto);
    return { service, repository, written };
}

function workspaceRow(rung: StoredRow['rung']): StoredRow {
    return {
        id: 'grant-1',
        scopeType: 'workspace',
        scopeId: WORKSPACE,
        category: 'machine.run',
        rung,
    };
}

describe('AutonomyGrantService: a changed level is written into the activity', () => {
    it('writes one record with both levels and the note', async () => {
        const { service, written } = setup([workspaceRow('ask')]);

        await service.write(HUMAN, {
            ownerUserId: OWNER,
            workspaceScopeId: WORKSPACE,
            scopeType: 'workspace',
            scopeId: WORKSPACE,
            category: 'machine.run',
            rung: 'auto',
            note: 'Builds need\nto run at night',
        });

        expect(written()).toHaveLength(1);
        expect(written()[0]).toMatchObject({
            userId: OWNER,
            actionType: ActivityActionType.SAFETY_RUNG_CHANGED,
            actorKind: 'user',
            details: {
                category: 'machine.run',
                before: 'ask',
                after: 'auto',
                scopeType: 'workspace',
                note: 'Builds need to run at night',
            },
        });
    });

    it('names the Agent when the level is for one Agent', async () => {
        const { service, written } = setup([workspaceRow('ask')]);

        await service.write(HUMAN, {
            ownerUserId: OWNER,
            workspaceScopeId: WORKSPACE,
            scopeType: 'agent',
            scopeId: AGENT,
            category: 'machine.run',
            rung: 'off',
            agentId: AGENT,
        });

        expect(written()[0].details).toMatchObject({
            before: 'ask',
            after: 'off',
            resourceType: 'agent',
            resourceId: AGENT,
            agentName: 'Scout',
        });
        expect(written()[0].summary).toBe(
            'Safety: “Run commands on a computer” changed from Ask to Off for Scout',
        );
    });

    it('writes nothing when the same level is chosen again', async () => {
        const { service, written } = setup([workspaceRow('ask')]);

        await service.write(HUMAN, {
            ownerUserId: OWNER,
            workspaceScopeId: WORKSPACE,
            scopeType: 'workspace',
            scopeId: WORKSPACE,
            category: 'machine.run',
            rung: 'ask',
        });

        expect(written()).toEqual([]);
    });

    it('says that a starting setting holds from now on', async () => {
        const { service, written } = setup([]);

        await service.write(HUMAN, {
            ownerUserId: OWNER,
            workspaceScopeId: WORKSPACE,
            scopeType: 'workspace',
            scopeId: WORKSPACE,
            category: 'machine.run',
            rung: 'ask',
        });

        expect(written()[0].details).toMatchObject({ before: 'start', after: 'ask' });
    });

    it('writes one record when a level is taken back', async () => {
        const { service, written } = setup([workspaceRow('off')]);

        await service.revert(HUMAN, OWNER, 'grant-1', { workspaceScopeId: WORKSPACE });

        expect(written()).toHaveLength(1);
        expect(written()[0].details).toMatchObject({ before: 'off', after: 'ask' });
    });

    it('keeps the change when the record can not be written', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        const log = jest.fn().mockRejectedValue(new Error('no connection'));
        const { service, repository } = setup([workspaceRow('auto')], log);

        const ladder = await service.write(HUMAN, {
            ownerUserId: OWNER,
            workspaceScopeId: WORKSPACE,
            scopeType: 'workspace',
            scopeId: WORKSPACE,
            category: 'machine.run',
            rung: 'off',
        });

        expect(repository.upsert).toHaveBeenCalledTimes(1);
        expect(ladder.entries).not.toHaveLength(0);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('no connection'));
        warn.mockRestore();
    });
});
