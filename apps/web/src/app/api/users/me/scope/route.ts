import { NextRequest, NextResponse } from 'next/server';
import { API_URL } from '@/lib/constants';
import { bffProxy } from '@/lib/api/bff-proxy';
import { API_SCOPE_HEADER, PERSONAL_SCOPE_SENTINEL } from '@/lib/workspace-scope';
import {
    selectionFromActiveScope,
    setWorkspaceSelectionCookie,
    workspaceSelectionOwner,
} from '@/lib/workspace-selection';

type ActiveScopeContext = { method: 'GET' | 'POST'; body?: unknown };

/**
 * Active-scope proxy for `GET`/`POST /api/users/me/scope` — the account's
 * selected workspace, which the Organization switcher changes.
 *
 * The upstream status and body are passed through verbatim — the scope
 * switcher reads both — so nothing here reshapes the response. A confirmed
 * answer (200) is also copied into this browser's selection cookie
 * (`@/lib/workspace-selection`), which the proxy reads to open new tabs,
 * bookmarks and reloads in the selected workspace. Only this route writes it,
 * and only from the API's answer: the cookie can never claim a workspace the
 * API did not confirm for this account.
 *
 * Account-level, so it is asked in the personal scope whatever tab it comes
 * from: the selection does not depend on the tab's Organization, and carrying
 * that Organization would make the API resolve its slug first — for a tab on an
 * Organization that was deleted, that answered 404 and the person could not
 * switch away at all.
 *
 * The method and body arrive as the handler's context rather than being read
 * inside it because `POST` must parse its JSON BEFORE entering the wrapper: a
 * malformed body has always answered `400 Invalid JSON body` ahead of the auth
 * check, and that ordering is preserved.
 */
const proxyActiveScope = bffProxy<ActiveScopeContext>(
    async ({ headers, token }, { method, body }) => {
        headers.set(API_SCOPE_HEADER, PERSONAL_SCOPE_SENTINEL);
        if (method === 'POST') {
            headers.set('Content-Type', 'application/json');
        }

        try {
            const upstream = await fetch(`${API_URL}/users/me/scope`, {
                method,
                headers,
                body: method === 'POST' ? JSON.stringify(body) : undefined,
                cache: 'no-store',
            });
            const text = await upstream.text();

            const response = new NextResponse(text || null, {
                status: upstream.status,
                headers: {
                    'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
                    'Cache-Control': 'no-store',
                },
            });
            if (upstream.status === 200) {
                const selection = selectionFromActiveScope(parseJson(text));
                if (selection !== null) {
                    setWorkspaceSelectionCookie(
                        response,
                        await workspaceSelectionOwner(token),
                        selection,
                    );
                }
            }
            return response;
        } catch (error) {
            console.error(`Failed to proxy ${method} /api/users/me/scope:`, error);
            return NextResponse.json({ error: 'Failed to access active scope' }, { status: 500 });
        }
    },
    {
        scope: 'none',
        reason: 'The selected workspace belongs to the account, not to the tab; it is asked in the personal scope so a tab on a deleted Organization can still switch away.',
    },
);

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

export async function GET(request: NextRequest) {
    return proxyActiveScope(request, { method: 'GET' });
}

export async function POST(request: NextRequest) {
    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    return proxyActiveScope(request, { method: 'POST', body });
}
