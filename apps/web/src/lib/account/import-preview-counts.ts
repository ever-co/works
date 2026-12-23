import type { ImportPreview } from '@/lib/api/account-transfer.types';

/** Each count of the file's Agents, Skills and Tasks the preview can show: its message key and field. */
const PREVIEW_COUNTS = [
    { key: 'agents', field: 'agentCount' },
    { key: 'skills', field: 'skillCount' },
    { key: 'tasks', field: 'taskCount' },
] as const satisfies readonly { key: string; field: keyof ImportPreview }[];

/** A message key under `dashboard.settings.data.import`. */
export type ImportPreviewCountKey = (typeof PREVIEW_COUNTS)[number]['key'];

export interface ImportPreviewCount {
    key: ImportPreviewCountKey;
    count: number;
}

/**
 * The Agents, Skills and Tasks a file holds, in order: each count the API sent, zero
 * included. A file without them (any version 1 file) shows none.
 */
export function importPreviewCounts(preview: ImportPreview): ImportPreviewCount[] {
    const counts: ImportPreviewCount[] = [];
    for (const { key, field } of PREVIEW_COUNTS) {
        const count = preview[field];
        if (typeof count === 'number') {
            counts.push({ key, count });
        }
    }
    return counts;
}
