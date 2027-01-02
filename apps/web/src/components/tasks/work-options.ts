import { getWorks } from '@/app/actions/dashboard/works';

/** Matches the bulk Work read the Teams page already does. */
export const WORK_PICKER_LIMIT = 100;
/**
 * `ownedOnly` filters on the client (the list API has no role filter), so a
 * first page full of Works shared with the caller could hide their own. Such a
 * picker reads on, page by page, up to this many Works.
 */
const OWNED_PICKER_MAX_WORKS = 1000;

export interface WorkOption {
    id: string;
    name: string;
    kind: string | null;
    userRole?: string;
}

interface WorkOptionsQuery {
    kinds?: readonly string[];
    ownedOnly?: boolean;
    /** Only the Works whose name, description or address matches. */
    search?: string;
    /** Stops the reading between two pages once nobody waits for it any more. */
    isCancelled?: () => boolean;
}

export type WorkOptionsRead =
    | { isRead: false; error: string }
    /** `error` beside Works: a later page failed, so the list may be short. */
    | { isRead: true; works: WorkOption[]; hasMore: boolean; error: string | null };

/** The Works a picker offers. An empty `error` is a failure that came without a text of its own. */
export async function readWorkOptions({
    kinds,
    ownedOnly = false,
    search,
    isCancelled = () => false,
}: WorkOptionsQuery): Promise<WorkOptionsRead> {
    // One kind asked for: the API filters, so the first page holds only that kind
    // (an account with many Works of other kinds still sees its App Works).
    const kindQuery = kinds && kinds.length === 1 ? { kind: kinds[0] } : {};
    const query = { limit: WORK_PICKER_LIMIT, ...kindQuery, ...(search ? { search } : {}) };
    const first = await getWorks(query);
    if (!first.success) return { isRead: false, error: first.error ?? '' };

    // Keyed by id: a Work updated between two page reads moves
    // up the `updatedAt` order and could otherwise appear twice.
    const byId = new Map(first.works.map((w) => [w.id, w]));
    let page: Awaited<ReturnType<typeof getWorks>> = first;
    let offset = first.works.length;
    let error: string | null = null;
    while (
        ownedOnly &&
        !isCancelled() &&
        page.works.length === WORK_PICKER_LIMIT &&
        offset < first.total &&
        offset < OWNED_PICKER_MAX_WORKS
    ) {
        page = await getWorks({ ...query, offset });
        if (!page.success) {
            // Keep the Works already read; say the list may be short.
            error = page.error ?? '';
            break;
        }
        offset += page.works.length;
        for (const w of page.works) byId.set(w.id, w);
    }

    const works = [...byId.values()]
        .map((w) => ({
            id: w.id,
            name: w.name,
            kind: w.kind ?? null,
            userRole: w.userRole,
        }))
        .filter((w) => !kinds || (w.kind !== null && kinds.includes(w.kind)));
    const hasMore = error === null && offset < first.total;
    return { isRead: true, works, hasMore, error };
}
