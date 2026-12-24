import { describe, expect, it } from 'vitest';
import type { ImportPreview } from '@/lib/api/account-transfer.types';
import { anyImportSkipped, importPreviewCounts } from './import-preview-counts';

function previewWith(over: Partial<ImportPreview>): ImportPreview {
    return {
        valid: true,
        errors: [],
        version: 2,
        includesSecrets: false,
        hasMaskedSecrets: false,
        profile: { username: 'lena.hart', email: 'lena.hart@example.com' },
        workCount: 1,
        totalItemCount: 0,
        userPluginCount: 0,
        conflicts: [],
        missingPlugins: [],
        ...over,
    };
}

describe('importPreviewCounts', () => {
    it('lists the Agents, Skills and Tasks of the file in that order, zero included', () => {
        const counts = importPreviewCounts(
            previewWith({ taskCount: 3, agentCount: 2, skillCount: 0 }),
        );

        expect(counts).toEqual([
            { key: 'agents', count: 2 },
            { key: 'skills', count: 0 },
            { key: 'tasks', count: 3 },
        ]);
    });

    it('lists none for a file without them', () => {
        expect(importPreviewCounts(previewWith({ version: 1 }))).toEqual([]);
    });

    it('adds how many Agents and Skills the import will skip', () => {
        const counts = importPreviewCounts(
            previewWith({
                agentCount: 2,
                skillCount: 3,
                taskCount: 1,
                agentsSkipped: 1,
                skillsSkipped: 3,
            }),
        );

        expect(counts).toStrictEqual([
            { key: 'agents', count: 2, skipped: 1 },
            { key: 'skills', count: 3, skipped: 3 },
            { key: 'tasks', count: 1 },
        ]);
        expect(anyImportSkipped(counts)).toBe(true);
    });

    it('adds no skipped count when none will be skipped or the API sent none', () => {
        const counts = importPreviewCounts(
            previewWith({ agentCount: 2, skillCount: 1, agentsSkipped: 0 }),
        );

        expect(counts).toStrictEqual([
            { key: 'agents', count: 2 },
            { key: 'skills', count: 1 },
        ]);
        expect(anyImportSkipped(counts)).toBe(false);
    });
});
