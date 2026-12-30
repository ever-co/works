import { describe, expect, it } from 'vitest';
import {
    agentMailRows,
    hasInvalidLimit,
    sendPolicyChanges,
    sendPolicyDraft,
} from './organization-email-policy';

describe('the e-mail rules of an organization', () => {
    it('starts every field empty when the organization sets nothing', () => {
        const draft = sendPolicyDraft(null);

        expect(draft.mode).toBe('inherit');
        expect(new Set(Object.values(draft.caps))).toEqual(new Set(['']));
        expect(sendPolicyChanges(null, draft)).toEqual({});
    });

    it('sends only what changed: a number, 0 for no limit, null to go back to the platform', () => {
        const stored = {
            defaultMode: 'draft-review' as const,
            caps: { inboxDailySends: 50, recipientsPerMessage: 10, workspaceDailySends: 200 },
        };
        const draft = sendPolicyDraft(stored);
        draft.mode = 'inherit';
        draft.caps.inboxDailySends = '0';
        draft.caps.recipientsPerMessage = '';
        draft.caps.workspaceMonthlySends = '4000';

        expect(sendPolicyChanges(stored, draft)).toEqual({
            defaultMode: null,
            caps: { inboxDailySends: 0, recipientsPerMessage: null, workspaceMonthlySends: 4000 },
        });
    });

    it('finds a limit that is no whole number', () => {
        const draft = sendPolicyDraft(null);
        expect(hasInvalidLimit(draft)).toBe(false);
        draft.caps.inboxBurstSends = '2.5';
        expect(hasInvalidLimit(draft)).toBe(true);
    });

    it('tells which Agents follow the rules and what the others set themselves', () => {
        const noCaps = {
            inboxDailySends: null,
            inboxBurstSends: null,
            inboxBurstRecipients: null,
            recipientsPerMessage: null,
        };
        const rows = agentMailRows(
            [
                { id: 'a', name: 'Nova' },
                { id: 'b', name: 'Orion' },
                { id: 'c', name: 'Vega' },
            ],
            [
                { agentId: 'b', mode: 'auto-send', caps: noCaps },
                { agentId: 'c', mode: 'draft-review', caps: { ...noCaps, inboxDailySends: 0 } },
            ],
        );

        expect(rows).toEqual([
            { id: 'a', name: 'Nova', ownMode: null, hasOwnLimits: false },
            { id: 'b', name: 'Orion', ownMode: 'auto-send', hasOwnLimits: false },
            { id: 'c', name: 'Vega', ownMode: 'draft-review', hasOwnLimits: true },
        ]);
    });
});
