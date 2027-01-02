import { describe, expect, it } from 'vitest';
import type { ImportResult } from '@/lib/api/account-transfer.types';
import { importResultCounts } from './import-result-counts';

function resultWith(over: Partial<ImportResult>): ImportResult {
    return {
        success: true,
        worksCreated: 0,
        worksUpdated: 0,
        worksSkipped: 0,
        userPluginsImported: 0,
        errors: [],
        warnings: [],
        ...over,
    };
}

describe('importResultCounts', () => {
    it('lists the counts above zero in the order the result shows them', () => {
        const counts = importResultCounts(
            resultWith({ worksCreated: 2, worksSkipped: 1, userPluginsImported: 3 }),
        );

        expect(counts).toEqual([
            { key: 'worksCreated', count: 2 },
            { key: 'worksSkipped', count: 1 },
            { key: 'pluginsImported', count: 3 },
        ]);
    });

    it('lists the Agents, Skills and Tasks a file restored or skipped', () => {
        const counts = importResultCounts(
            resultWith({
                worksCreated: 1,
                agentsImported: 2,
                agentsSkipped: 1,
                skillsImported: 0,
                skillsSkipped: 4,
                tasksImported: 5,
                tasksSkipped: 0,
            }),
        );

        expect(counts).toEqual([
            { key: 'worksCreated', count: 1 },
            { key: 'agentsImported', count: 2 },
            { key: 'agentsSkipped', count: 1 },
            { key: 'skillsSkipped', count: 4 },
            { key: 'tasksImported', count: 5 },
        ]);
    });

    it('lists only the Agent, Skill and Task counts for a file without Works or plugins', () => {
        const counts = importResultCounts(
            resultWith({ agentsImported: 3, skillsSkipped: 1, tasksImported: 2 }),
        );

        expect(counts).toEqual([
            { key: 'agentsImported', count: 3 },
            { key: 'skillsSkipped', count: 1 },
            { key: 'tasksImported', count: 2 },
        ]);
    });

    it('lists no Agent, Skill or Task count for a file that carries none', () => {
        const counts = importResultCounts(resultWith({ worksUpdated: 3 }));

        expect(counts).toEqual([{ key: 'worksUpdated', count: 3 }]);
    });

    it('lists nothing for an import that changed nothing', () => {
        expect(importResultCounts(resultWith({}))).toEqual([]);
    });
});
