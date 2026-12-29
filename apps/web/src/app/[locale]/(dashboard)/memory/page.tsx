import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { memoryAPI, EMPTY_MEMORY_RESPONSE, type MemoryResponse } from '@/lib/api/memory';
import {
    memoryFactsAPI,
    settleInitialMemoryFacts,
    withFactOnTop,
    type InitialMemoryFacts,
} from '@/lib/api/memory-facts';
import {
    knowledgeLibraryAPI,
    EMPTY_LIBRARY_LIST,
    EMPTY_LIBRARY_TREE,
} from '@/lib/api/knowledge-library';
import type { KnowledgeLibraryInitialData } from '@/lib/api/knowledge-library-types';
import { meetingsAPI, type Meeting } from '@/lib/api/meetings';
import {
    MEETINGS_PAGE_SIZE,
    buildMeetingsHref,
    parseMeetingsSearchParams,
} from '@/lib/api/meetings-page-params';
import { workAPI } from '@/lib/api/work';
import { loadErrorText } from '@/lib/api/load-error-text';
import { ROUTES } from '@/lib/constants';
import { MemoryShell, type MemoryMeetingsData } from '@/components/memory';
import type { MeetingWorkOption } from '@/components/meetings';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.memoryPage');
    return { title: t('title') };
}

const WORK_OPTIONS_LIMIT = 100;

interface InitialMemory {
    memory: MemoryResponse;
    loadFailed: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The fact a `?fact=` link names, or undefined for anything that is no fact id. */
function linkedFactId(value: string | string[] | undefined): string | undefined {
    const isFactId = typeof value === 'string' && UUID_RE.test(value);
    return isFactId ? value : undefined;
}

/**
 * Org-wide Memory (Cortex P1) — `/memory` catalog page.
 *
 * Server-fetches the initial aggregation once (documents + facets +
 * counts for the active Organization). The fetch is defensive,
 * so a flaky API never takes the page down: the shell then says that the
 * documents could not be loaded and offers Try again. With no resolvable
 * Organization the API itself returns an empty payload, so the shell reads
 * `documents.length === 0` and shows the empty state.
 *
 * The page also owns the **Meetings block** (`#meetings`), which used to
 * be the standalone `/meetings` catalog — meetings are a memory source,
 * every transcript and summary lands in Memory
 * (docs/specs/features/navigation-consolidation). Its `source`/`workId`/
 * `offset` params are whitelisted by the shared helper before they reach
 * the API, and its two side fetches are independently defensive: a
 * meetings failure surfaces as a load-error box *inside the block* and a
 * works failure just costs the "routed to" filter its options. Neither
 * can take the Memory page down.
 *
 * The page also server-fetches the first page of **memory facts** (AW-07)
 * for the Facts block at the top of the shell; its search, views and writes
 * re-query the `/api/memory/facts` BFF from the client.
 *
 * `?fact=<id>` opens the page on one saved fact, listed first and marked.
 * That is where global search sends the reader. A fact that is gone, or
 * belongs to another workspace, leaves the page as it always was.
 *
 * All interactivity (search, filter chips, view toggle) lives in the
 * client `MemoryShell`, which re-queries the same-origin BFF proxy
 * (`/api/memory`).
 *
 * **Library view** (`?view=library`): the Knowledge library is a second
 * view of this same page, not a route of its own. On that deep link the
 * page also pre-fetches the library's folder rail and first page so the
 * view paints without a loading flash; both reads are defensive, and a
 * failure hands the panel an empty shelf flagged for a retry. Without
 * `?view=library` nothing extra is fetched — the overview costs what it
 * always did.
 */
export default async function MemoryPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const rawSearchParams = await searchParams;
    const query = parseMeetingsSearchParams(rawSearchParams);
    const { source, workId, offset } = query;
    const initialView = rawSearchParams.view === 'library' ? 'library' : undefined;
    const factId = linkedFactId(rawSearchParams.fact);

    const initialPromise: Promise<InitialMemory> = memoryAPI.get({ limit: 200 }).then(
        (memory) => ({ memory, loadFailed: false }),
        () => ({ memory: EMPTY_MEMORY_RESPONSE, loadFailed: true }),
    );

    const worksPromise = workAPI
        .getAll({ limit: WORK_OPTIONS_LIMIT })
        .then<MeetingWorkOption[]>((res) =>
            (res?.works ?? []).map((work) => ({ id: work.id, name: work.name })),
        )
        .catch<MeetingWorkOption[]>(() => []);

    // A `+1` look-ahead row is what tells the block whether a next page
    // exists without a second count query.
    const meetingsPromise = meetingsAPI
        .list({ source, workId, offset, limit: MEETINGS_PAGE_SIZE + 1 })
        .then((rows) => ({ rows, error: null as string | null }))
        .catch(async (err: unknown) => ({
            rows: [] as Meeting[],
            error: await loadErrorText(err),
        }));

    // Memory facts (AW-07) — first page of the "All" view. Defensive like the
    // two fetches above: a failure never takes the page down. It is not passed
    // off as an empty workspace either — the Facts block says the load failed
    // and offers Retry, and every write still works.
    const factsPromise: Promise<InitialMemoryFacts> = settleInitialMemoryFacts(
        memoryFactsAPI.list({ view: 'all' }),
    );
    const linkedFactPromise = factId
        ? memoryFactsAPI.get(factId).catch(() => null)
        : Promise.resolve(null);

    const libraryPromise: Promise<KnowledgeLibraryInitialData | undefined> =
        initialView === 'library'
            ? Promise.all([
                  knowledgeLibraryAPI.tree().then(
                      (tree) => ({ tree, failed: false }),
                      () => ({ tree: EMPTY_LIBRARY_TREE, failed: true }),
                  ),
                  knowledgeLibraryAPI.list().then(
                      (list) => ({ list, failed: false }),
                      () => ({ list: EMPTY_LIBRARY_LIST, failed: true }),
                  ),
              ]).then(([tree, list]) => ({
                  tree: tree.tree,
                  list: list.list,
                  loadFailed: tree.failed || list.failed,
              }))
            : Promise.resolve(undefined);

    const [initial, works, meetingsResult, firstFacts, linkedFact, library] = await Promise.all([
        initialPromise,
        worksPromise,
        meetingsPromise,
        factsPromise,
        linkedFactPromise,
        libraryPromise,
    ]);
    const facts = withFactOnTop(firstFacts, linkedFact);

    const hasNext = meetingsResult.rows.length > MEETINGS_PAGE_SIZE;
    const pageMeetings = hasNext
        ? meetingsResult.rows.slice(0, MEETINGS_PAGE_SIZE)
        : meetingsResult.rows;

    const meetings: MemoryMeetingsData = {
        meetings: pageMeetings,
        works,
        loadError: meetingsResult.error,
        filters: { source, workId },
        pagination: {
            offset,
            hasPrevious: offset > 0,
            hasNext,
            previousHref: buildMeetingsHref(
                ROUTES.DASHBOARD_MEMORY,
                { source, workId, offset: Math.max(0, offset - MEETINGS_PAGE_SIZE) },
                '#meetings',
            ),
            nextHref: buildMeetingsHref(
                ROUTES.DASHBOARD_MEMORY,
                { source, workId, offset: offset + MEETINGS_PAGE_SIZE },
                '#meetings',
            ),
        },
    };

    return (
        <MemoryShell
            initial={initial.memory}
            initialLoadFailed={initial.loadFailed}
            meetings={meetings}
            facts={facts.facts}
            factsLoadFailed={facts.loadFailed}
            linkedFactId={linkedFact?.id}
            initialView={initialView}
            library={library}
        />
    );
}
