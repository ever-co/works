import type { ImportPreview } from '@/lib/api/account-transfer.types';

/**
 * Each count of the file's Agents, Skills and Tasks the preview can show: its message key, its
 * field, and the field of how many of them the import will skip.
 */
const PREVIEW_COUNTS = [
    { key: 'agents', field: 'agentCount', skippedField: 'agentsSkipped' },
    { key: 'skills', field: 'skillCount', skippedField: 'skillsSkipped' },
    { key: 'tasks', field: 'taskCount', skippedField: null },
] as const satisfies readonly {
    key: string;
    field: keyof ImportPreview;
    skippedField: keyof ImportPreview | null;
}[];

type SkippedField = (typeof PREVIEW_COUNTS)[number]['skippedField'];

/** A message key under `dashboard.settings.data.import`. */
export type ImportPreviewCountKey = (typeof PREVIEW_COUNTS)[number]['key'];

export interface ImportPreviewCount {
    key: ImportPreviewCountKey;
    count: number;
    /** How many of them the import will skip, when the API counted some. */
    skipped?: number;
}

function skippedOf(preview: ImportPreview, field: SkippedField): number {
    if (field === null) {
        return 0;
    }
    const skipped = preview[field];
    if (typeof skipped !== 'number') {
        return 0;
    }
    return skipped;
}

/**
 * The Agents, Skills and Tasks a file holds, in order: each count the API sent, zero
 * included, with how many of them the import will skip when that is above zero. A file
 * without them (any version 1 file) shows none.
 */
export function importPreviewCounts(preview: ImportPreview): ImportPreviewCount[] {
    const counts: ImportPreviewCount[] = [];
    for (const { key, field, skippedField } of PREVIEW_COUNTS) {
        const count = preview[field];
        if (typeof count !== 'number') {
            continue;
        }
        const entry: ImportPreviewCount = { key, count };
        const skipped = skippedOf(preview, skippedField);
        if (skipped > 0) {
            entry.skipped = skipped;
        }
        counts.push(entry);
    }
    return counts;
}

/** Whether the import will skip any of the file's Agents or Skills. */
export function anyImportSkipped(counts: ImportPreviewCount[]): boolean {
    return counts.some((entry) => entry.skipped !== undefined);
}
