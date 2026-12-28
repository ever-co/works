import { describe, expect, it } from 'vitest';
import type { AgentStoredToolGrant, ScopeToolAccessPayload } from '@ever-works/contracts';
import {
    applyToolAccessChange,
    blocksSomething,
    rulesByName,
    rulesByNameAbove,
    saysNothing,
    toolAccessState,
} from './tool-access';

function row(over: Partial<AgentStoredToolGrant>): AgentStoredToolGrant {
    return { id: 'g1', allow: null, deny: null, note: null, ...over };
}

describe('applyToolAccessChange', () => {
    it('keeps every other rule and the note when a rule is added or removed', () => {
        const stored = row({ allow: ['*'], deny: ['deploy_*'], note: 'Asked by the auditor' });

        const added = applyToolAccessChange(stored, { kind: 'add-rule', rule: ' mcp__crm__* ' });
        expect(added).toEqual({
            allow: ['*'],
            deny: ['deploy_*', 'mcp__crm__*'],
            note: 'Asked by the auditor',
        });

        const removed = applyToolAccessChange(row(added), {
            kind: 'remove-rule',
            rule: 'DEPLOY_*',
        });
        expect(removed.deny).toEqual(['mcp__crm__*']);
        expect(removed.note).toBe('Asked by the auditor');
    });

    it('does not store the same rule twice', () => {
        const stored = row({ deny: ['sendEmail'] });
        const lists = applyToolAccessChange(stored, { kind: 'add-rule', rule: 'sendemail' });
        expect(lists.deny).toEqual(['sendEmail']);
    });
});

describe('saysNothing', () => {
    it('is true only when the level blocks nothing and carries no note', () => {
        expect(saysNothing({ deny: [] })).toBe(true);
        expect(saysNothing({ deny: ['sendEmail'] })).toBe(false);
        // An empty allow list blocks everything: the row must never be dropped.
        expect(saysNothing({ allow: [], deny: [] })).toBe(false);
        expect(saysNothing({ deny: [], note: 'Why' })).toBe(false);
    });
});

describe('a Work below an Organization that has a list of allowed tools', () => {
    const access: ScopeToolAccessPayload = {
        scopeType: 'work',
        scopeId: 'work-1',
        tools: [
            {
                name: 'sendEmail',
                description: 'Send an email.',
                source: 'facade',
                decision: {
                    allowed: false,
                    toolName: 'sendEmail',
                    source: 'default',
                    code: 'tool-not-granted',
                },
            },
        ],
        grants: {
            matrix: { allow: ['searchWeb'], deny: ['deploy_*'] },
            source: 'work',
            chain: [
                { scope: 'default', id: null, allow: ['*'], deny: [], rejected: [] },
                { scope: 'organization', id: 'o1', allow: ['searchWeb'], deny: [], rejected: [] },
                { scope: 'work', id: 'work-1', allow: [], deny: ['deploy_*'], rejected: [] },
            ],
        },
        grantRow: row({ deny: ['deploy_*', 'sendEmail'] }),
    };

    it('names the Organization, whose list leaves the tool out', () => {
        const unlisted = { ...access, grantRow: row({ deny: ['deploy_*'] }) };
        expect(toolAccessState(access.tools[0], unlisted)).toEqual({
            kind: 'blocked-above',
            level: 'organization',
        });
    });

    it('names the Organization also when the Work has a list of its own', () => {
        // Adding the tool to the list of the Work would change nothing.
        const listed = { ...access, grantRow: row({ allow: ['createTask'] }) };
        expect(toolAccessState(access.tools[0], listed)).toEqual({
            kind: 'blocked-above',
            level: 'organization',
        });
    });

    it('lists by name only the rules that no switch stands for', () => {
        expect(rulesByName(access)).toEqual(['deploy_*']);
    });
});

describe('a rule of the Organization for the tools of an MCP server', () => {
    const access: ScopeToolAccessPayload = {
        scopeType: 'work',
        scopeId: 'work-1',
        tools: [
            {
                name: 'searchWeb',
                description: 'Search the web.',
                source: 'facade',
                decision: { allowed: true, toolName: 'searchWeb', source: 'default' },
            },
        ],
        grants: {
            matrix: { allow: ['*'], deny: ['mcp__crm__*'] },
            source: 'organization',
            chain: [
                { scope: 'default', id: null, allow: ['*'], deny: [], rejected: [] },
                {
                    scope: 'organization',
                    id: 'o1',
                    allow: [],
                    deny: ['mcp__crm__*'],
                    rejected: [],
                },
                { scope: 'work', id: 'work-1', allow: [], deny: [], rejected: [] },
            ],
        },
        grantRow: null,
    };

    it('is named at the Work, although no tool of the list is blocked', () => {
        expect(rulesByName(access)).toEqual([]);
        expect(rulesByNameAbove(access)).toEqual([{ rule: 'mcp__crm__*', level: 'organization' }]);
        expect(blocksSomething(access)).toBe(true);
    });

    it('belongs to the Organization itself in the card of the Organization', () => {
        const own: ScopeToolAccessPayload = {
            ...access,
            scopeType: 'organization',
            scopeId: 'o1',
            grantRow: row({ deny: ['mcp__crm__*'] }),
        };
        expect(rulesByName(own)).toEqual(['mcp__crm__*']);
        expect(rulesByNameAbove(own)).toEqual([]);
    });
});
