// Same posture as `tool-grants.controller.spec.ts`: the agent barrels are
// stubbed and every dependency is injected. `decideToolGrant` and the chain
// resolver are the REAL pure functions, required from their leaf module,
// because the verdict per tool is what this read is for.
jest.mock('@ever-works/agent/policy', () => {
    const { decideToolGrant } = jest.requireActual(
        '../../../../packages/agent/src/policy/tool-grant',
    );
    return { ToolGrantService: class {}, ToolGrantRepository: class {}, decideToolGrant };
});
jest.mock('@ever-works/agent/services', () => ({ WorkOwnershipService: class {} }));
jest.mock('@ever-works/agent/facades', () => ({ ConnectionScopesFacadeService: class {} }));
jest.mock('@ever-works/agent/database', () => ({
    AgentRepository: class {},
    OrganizationRepository: class {},
    UserRepository: class {},
    AuthAccountRepository: class {},
    buildPluginProviderId: (id: string) => id,
}));

import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AgentToolCatalogEntry } from '@ever-works/contracts';
import { resolveToolGrantChain } from '../../../../packages/agent/src/policy/tool-grant';
import { ToolGrantsController } from './tool-grants.controller';

const CATALOG: AgentToolCatalogEntry[] = [
    { name: 'searchWeb', description: 'Search.', gatedByPermission: null, source: 'facade' },
    { name: 'createTask', description: 'Create.', gatedByPermission: null, source: 'domain' },
    { name: 'getActivity', description: 'Read.', gatedByPermission: null, source: 'builtin' },
];

const WORK_ROW = {
    id: 'grant-work',
    userId: 'marie',
    scopeType: 'work',
    scopeId: 'work-1',
    allow: null,
    deny: ['createTask'],
    note: null,
};

const RESOLVED = resolveToolGrantChain([
    { scope: 'organization', id: 'org-1', grant: { deny: ['searchWeb'] } },
    { scope: 'work', id: 'work-1', grant: { deny: ['createTask'] } },
]);

describe('GET /api/tool-grants/tools', () => {
    const auth = { userId: 'marie' } as never;

    function make(overrides: { ensureAccess?: jest.Mock; resolve?: jest.Mock } = {}) {
        const resolve = overrides.resolve ?? jest.fn().mockResolvedValue(RESOLVED);
        const list = jest
            .fn()
            .mockResolvedValue([{ ...WORK_ROW, id: 'grant-other', scopeId: 'work-2' }, WORK_ROW]);
        const ensureAccess = overrides.ensureAccess ?? jest.fn().mockResolvedValue({});
        const controller = new ToolGrantsController(
            { resolve, list } as never,
            { ensureAccess } as never,
            { findByIdAndUser: jest.fn() } as never,
            { findById: jest.fn() } as never,
            { findById: jest.fn() } as never,
            undefined,
            () => CATALOG,
        );
        return { controller, resolve, ensureAccess };
    }

    it('says for every tool whether it is allowed at the Work, and which level decided', async () => {
        const { controller, resolve } = make();

        const payload = await controller.listScopeTools(auth, {
            scopeType: 'work',
            scopeId: 'work-1',
        });

        expect(resolve).toHaveBeenCalledWith({ userId: 'marie', workId: 'work-1' });
        const verdicts = payload.tools.map((tool) => [
            tool.name,
            tool.decision.allowed,
            tool.decision.source,
        ]);
        expect(verdicts).toEqual([
            ['searchWeb', false, 'organization'],
            ['createTask', false, 'work'],
            ['getActivity', true, 'default'],
        ]);
        expect(payload.grantRow).toEqual({
            id: 'grant-work',
            allow: null,
            deny: ['createTask'],
            note: null,
        });
    });

    it('refuses a Work the caller cannot reach before anything is read', async () => {
        const ensureAccess = jest.fn().mockRejectedValue(new NotFoundException('nope'));
        const { controller, resolve } = make({ ensureAccess });

        await expect(
            controller.listScopeTools(auth, { scopeType: 'work', scopeId: 'work-9' }),
        ).rejects.toBeInstanceOf(NotFoundException);
        expect(resolve).not.toHaveBeenCalled();
    });

    it('fails instead of showing every tool as allowed when the grants could not be read', async () => {
        const resolve = jest.fn().mockResolvedValue({
            matrix: { allow: ['*'], deny: [] },
            source: 'default',
            chain: [],
        });
        const { controller } = make({ resolve });

        await expect(
            controller.listScopeTools(auth, { scopeType: 'work', scopeId: 'work-1' }),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });
});
