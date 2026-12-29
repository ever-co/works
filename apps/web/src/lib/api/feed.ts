import 'server-only';
import type {
    FeedActorsDto,
    FeedAwaySummaryResponseDto,
    FeedPageDto,
    FeedSeenDto,
    FeedSeenRequestDto,
} from '@ever-works/contracts';
import { serverFetch, serverMutation } from './server-api';

/**
 * Live Feed — typed server client for `/api/feed`. `serverFetch` attaches the session bearer and the
 * active workspace scope header, so the API bounds every read by the owner
 * and the selected scope; nothing here can name another user.
 */
export interface GetFeedPageParams {
    agentIds?: readonly string[];
    kinds?: readonly string[];
    failedOnly?: boolean;
    cursor?: string | null;
    limit?: number;
    /** The `window` of an away summary: only the entries it counted. */
    window?: string;
}

export function buildFeedPageQuery(params: GetFeedPageParams = {}): string {
    const searchParams = new URLSearchParams();
    if (params.agentIds && params.agentIds.length > 0) {
        searchParams.set('agentIds', params.agentIds.join(','));
    }
    if (params.kinds && params.kinds.length > 0) {
        searchParams.set('kinds', params.kinds.join(','));
    }
    if (params.failedOnly) searchParams.set('failedOnly', 'true');
    if (params.cursor) searchParams.set('cursor', params.cursor);
    if (params.window) searchParams.set('window', params.window);
    if (params.limit !== undefined) searchParams.set('limit', String(params.limit));
    const query = searchParams.toString();
    return query ? `?${query}` : '';
}

export const feedAPI = {
    page: async (params?: GetFeedPageParams): Promise<FeedPageDto> =>
        serverFetch<FeedPageDto>(`/feed${buildFeedPageQuery(params)}`),

    actors: async (windowHours?: number): Promise<FeedActorsDto> =>
        serverFetch<FeedActorsDto>(
            `/feed/actors${windowHours !== undefined ? `?windowHours=${encodeURIComponent(String(windowHours))}` : ''}`,
        ),

    unseen: async (): Promise<FeedSeenDto> => serverFetch<FeedSeenDto>('/feed/unseen'),

    markSeen: async (request: FeedSeenRequestDto): Promise<FeedSeenDto> =>
        serverMutation<FeedSeenDto>({
            endpoint: '/feed/seen',
            data: request,
            method: 'POST',
            wrapInData: false,
        }),

    awaySummary: async (): Promise<FeedAwaySummaryResponseDto> =>
        serverFetch<FeedAwaySummaryResponseDto>('/feed/away-summary'),

    dismissAwaySummary: async (): Promise<void> => {
        await serverMutation<unknown>({
            endpoint: '/feed/away-summary/dismiss',
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },
};
