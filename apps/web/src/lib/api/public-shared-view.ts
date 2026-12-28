import 'server-only';
import { cache } from 'react';
import type { PublishedBoardDto, SharedViewSessionDto } from '@ever-works/contracts/api';
import { API_URL } from '@/lib/constants';
import { readSharedViewAnswer, type SharedViewAnswer } from '@/lib/shared-view/shared-view-answer';
import { clientIpHeaders } from './client-ip';

const TIMEOUT_MS = 10_000;
const RELAYED_HEADERS = ['Content-Type', 'Retry-After', 'X-Robots-Tag'];

/**
 * The public API behind a share link. Of the visitor it receives the address its limits count by,
 * and nothing else: no session cookie is read here. The token and the view session travel in a
 * body and in a header, because an address ends up in request logs.
 */
async function callSharedViewApi(
    path: string,
    init: { method: string; headers: Record<string, string>; body?: string },
): Promise<Response> {
    const visitorAddress = await clientIpHeaders();
    return fetch(`${API_URL}/public/shared-view/${path}`, {
        ...init,
        headers: { ...init.headers, ...visitorAddress },
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
}

export function requestSharedViewSession(token: string): Promise<Response> {
    return callSharedViewApi('sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
    });
}

export function requestPublishedBoard(authorization: string): Promise<Response> {
    return callSharedViewApi('board', {
        method: 'GET',
        headers: { Authorization: authorization },
    });
}

export interface OpenedSharedView {
    session: SharedViewSessionDto;
    board: Exclude<SharedViewAnswer<PublishedBoardDto>, { kind: 'notActive' }>;
}

/** One visit: the exchange of the token and the first board. Metadata and page share it. */
export const openSharedView = cache(
    async (token: string): Promise<SharedViewAnswer<OpenedSharedView>> => {
        const opened = await readSharedViewAnswer<SharedViewSessionDto>(
            requestSharedViewSession(token),
        );
        if (opened.kind !== 'ok') return opened;

        const board = await readSharedViewAnswer<PublishedBoardDto>(
            requestPublishedBoard(`Bearer ${opened.value.viewSession}`),
        );
        if (board.kind === 'notActive') return board;
        return { kind: 'ok', value: { session: opened.value, board } };
    },
);

/** Hand an answer of the public API on to the visitor's browser, which stores it nowhere. */
export async function relaySharedViewAnswer(request: Promise<Response>): Promise<Response> {
    const headers = new Headers({
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
    });
    try {
        const answer = await request;
        const body = await answer.text();
        for (const name of RELAYED_HEADERS) {
            const value = answer.headers.get(name);
            if (value) headers.set(name, value);
        }
        return new Response(body, { status: answer.status, headers });
    } catch {
        return Response.json({ message: 'shared_view_unavailable' }, { status: 503, headers });
    }
}
