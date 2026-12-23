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

    it('lists nothing for an import that changed nothing', () => {
        expect(importResultCounts(resultWith({}))).toEqual([]);
    });
});
