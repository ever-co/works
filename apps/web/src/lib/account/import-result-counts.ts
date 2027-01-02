import type { ImportResult } from '@/lib/api/account-transfer.types';

/** Each count the import result can show: its message key and the field of the result it reads. */
const RESULT_COUNTS = [
    { key: 'worksCreated', field: 'worksCreated' },
    { key: 'worksUpdated', field: 'worksUpdated' },
    { key: 'worksSkipped', field: 'worksSkipped' },
    { key: 'pluginsImported', field: 'userPluginsImported' },
    { key: 'agentsImported', field: 'agentsImported' },
    { key: 'agentsSkipped', field: 'agentsSkipped' },
    { key: 'skillsImported', field: 'skillsImported' },
    { key: 'skillsSkipped', field: 'skillsSkipped' },
    { key: 'tasksImported', field: 'tasksImported' },
    { key: 'tasksSkipped', field: 'tasksSkipped' },
] as const satisfies readonly { key: string; field: keyof ImportResult }[];

/** A message key under `dashboard.settings.data.import`. */
export type ImportResultCountKey = (typeof RESULT_COUNTS)[number]['key'];

export interface ImportResultCount {
    key: ImportResultCountKey;
    count: number;
}

/** The counts an import result shows, in order: only those above zero, as the API returned them. */
export function importResultCounts(result: ImportResult): ImportResultCount[] {
    const counts: ImportResultCount[] = [];
    for (const { key, field } of RESULT_COUNTS) {
        const count = result[field] ?? 0;
        if (count > 0) {
            counts.push({ key, count });
        }
    }
    return counts;
}
