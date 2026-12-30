import { fleetRequest, type FleetCliRequest } from '../commands/fleet/fleet-client';

interface Page<T> {
    data: T[];
    meta: { total: number };
}

/** The platform gives at most this many rows at once. */
const PAGE_SIZE = 200;

/** Every row of a list, page after page. */
export async function loadAllPages<T>(
    path: string,
    query: FleetCliRequest['query'] = {},
): Promise<T[]> {
    const rows: T[] = [];
    while (true) {
        const page = await fleetRequest<Page<T>>({
            method: 'GET',
            path,
            query: { ...query, limit: PAGE_SIZE, offset: rows.length },
        });
        rows.push(...page.data);
        const isLastPage = page.data.length === 0 || rows.length >= page.meta.total;
        if (isLastPage) {
            return rows;
        }
    }
}
