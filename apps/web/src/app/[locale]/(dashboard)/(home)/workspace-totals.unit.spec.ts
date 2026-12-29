import { describe, expect, it } from 'vitest';
import { workspaceTotals } from './workspace-totals';

const STATS = {
    success: true,
    totalWorks: 5,
    totalItems: 120,
    activeWebsites: 3,
    totalMissions: 2,
    totalIdeas: 7,
};
const NO_STATS = {
    success: false,
    totalWorks: 0,
    totalItems: 0,
    activeWebsites: 0,
    totalMissions: 0,
    totalIdeas: 0,
};

describe('the totals on Home', () => {
    it('are the ones the API counted', () => {
        const { success: _success, ...counted } = STATS;

        expect(workspaceTotals(STATS, { success: true, total: 5 })).toEqual(counted);
    });

    it('are not known, instead of 0, when they could not be read', () => {
        const totals = workspaceTotals(NO_STATS, { success: false, total: 0 });

        expect(totals).toEqual({
            totalWorks: null,
            totalItems: null,
            activeWebsites: null,
            totalMissions: null,
            totalIdeas: null,
        });
    });

    it('take the number of Works from their list when only that one answered', () => {
        const totals = workspaceTotals(NO_STATS, { success: true, total: 5 });

        expect(totals.totalWorks).toBe(5);
        expect(totals.totalItems).toBeNull();
    });
});
