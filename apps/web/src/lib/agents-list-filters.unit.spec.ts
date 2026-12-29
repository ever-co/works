import { describe, expect, it } from 'vitest';
import {
    agentsListHref,
    agentsListQuery,
    hasAgentsListFilters,
    parseAgentsListFilters,
} from './agents-list-filters';

describe('agents list filters', () => {
    it('reads the choices from the address and ignores what it does not know', () => {
        expect(
            parseAgentsListFilters({ status: 'error', scope: ['work'], search: ' press ' }),
        ).toEqual({ status: 'error', scope: 'work', search: 'press' });

        const unknown = parseAgentsListFilters({ status: 'archived', scope: 'moon' });
        expect(unknown).toEqual({ status: null, scope: null, search: '' });
        expect(hasAgentsListFilters(unknown)).toBe(false);
    });

    it('asks for running Agents too when only active ones are wanted', () => {
        const filters = parseAgentsListFilters({ status: 'active' });

        expect(agentsListQuery(filters)).toEqual({ statuses: ['active', 'running'] });
    });

    it('keeps the tab of the page and drops a choice that is taken back', () => {
        const current = new URLSearchParams('tab=shared&status=error&search=press');

        expect(
            agentsListHref('/agents', current, { status: null, scope: 'idea', search: '' }),
        ).toBe('/agents?tab=shared&scope=idea');
        expect(
            agentsListHref('/agents', new URLSearchParams('status=error'), {
                status: null,
                scope: null,
                search: '',
            }),
        ).toBe('/agents');
    });
});
