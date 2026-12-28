import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentStoredToolGrant } from '@ever-works/contracts';

const listScopeTools = vi.fn();
const upsert = vi.fn();
const remove = vi.fn();

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'marie' }) }));
vi.mock('@/lib/access-levels-data', () => ({ loadAccessLevels: async () => [] }));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError: class extends Error {} }));
vi.mock('@/lib/api/tool-grants', () => ({
    toolGrantsAPI: {
        listScopeTools: (...args: unknown[]) => listScopeTools(...args),
        upsert: (...args: unknown[]) => upsert(...args),
        remove: (...args: unknown[]) => remove(...args),
    },
}));

import { changeToolAccessAction, clearToolAccessAction } from './tool-access';

const ORGANIZATION = { scopeType: 'organization', scopeId: 'org-1' } as const;

function stored(grantRow: AgentStoredToolGrant | null) {
    listScopeTools.mockResolvedValue({ ...ORGANIZATION, tools: [], grantRow });
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('changeToolAccessAction', () => {
    it('blocks a tool on top of the rules that are stored now', async () => {
        // Another tab blocked `sendEmail` after this browser loaded the card.
        stored({ id: 'g1', allow: null, deny: ['sendEmail'], note: null });

        const result = await changeToolAccessAction(ORGANIZATION, {
            kind: 'tool',
            name: 'openPullRequest',
            allowed: false,
        });

        expect(result.success).toBe(true);
        expect(upsert).toHaveBeenCalledWith({
            ...ORGANIZATION,
            deny: ['sendEmail', 'openPullRequest'],
        });
    });

    it('drops the row when the last rule goes, so the level only inherits again', async () => {
        stored({ id: 'g1', allow: null, deny: ['sendEmail'], note: null });

        await changeToolAccessAction(ORGANIZATION, {
            kind: 'tool',
            name: 'sendEmail',
            allowed: true,
        });

        expect(remove).toHaveBeenCalledWith('g1');
        expect(upsert).not.toHaveBeenCalled();
    });

    it('says that nothing was saved when the server refuses', async () => {
        stored(null);
        upsert.mockRejectedValueOnce(new Error('404'));

        const result = await changeToolAccessAction(ORGANIZATION, {
            kind: 'add-rule',
            rule: 'mcp__crm__*',
        });

        expect(result).toEqual({ success: false, reason: 'failed' });
    });
});

describe('clearToolAccessAction', () => {
    it('removes the row of this level only', async () => {
        stored({ id: 'g1', allow: null, deny: ['sendEmail'], note: null });

        await clearToolAccessAction(ORGANIZATION);

        expect(listScopeTools).toHaveBeenCalledWith(ORGANIZATION);
        expect(remove).toHaveBeenCalledExactlyOnceWith('g1');
    });
});
