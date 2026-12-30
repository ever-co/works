import { NextRequest, NextResponse } from 'next/server';
import { API_URL } from '@/lib/constants';
import { getAuthAccessCookie } from '@/lib/auth/cookies';
import { applyBffWorkspaceScope } from '@/lib/api/bff-scope';

/**
 * Runs ledger (AW-09) — the web route behind **Download CSV** in the Runs
 * view. PIPES the API's stream through, so a month of runs never sits in this
 * process's memory. The button fetches this route instead of linking to it,
 * because a refused download has to say why.
 *
 * Mirrors apps/web/src/app/api/credits/usage/export/route.ts.
 */

// Security: allowlist of query parameters forwarded to the upstream API.
const ALLOWED_PARAMS = new Set([
    'granularity',
    'date',
    'windowDays',
    'timezone',
    'agentId',
    'kind',
    'status',
    'failureCode',
    'workId',
    'missionId',
    'tool',
    'q',
    'format',
]);

/** What the page needs from a refusal; anything else the API said stays here. */
const REFUSAL_FIELDS = ['code', 'reason', 'limit', 'actual', 'message'] as const;

const FALLBACK_DISPOSITION = 'attachment; filename="runs.csv"';

async function refusalOf(response: Response): Promise<Record<string, unknown>> {
    const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const refusal: Record<string, unknown> = { error: 'Failed to export runs' };
    for (const field of REFUSAL_FIELDS) {
        if (answer?.[field] !== undefined) refusal[field] = answer[field];
    }
    return refusal;
}

function safeDisposition(upstream: string | null): string {
    const isSafe = upstream !== null && !/[\r\n]/.test(upstream);
    if (isSafe) return upstream;
    return FALLBACK_DISPOSITION;
}

export async function GET(request: NextRequest) {
    const token = await getAuthAccessCookie();

    let headers = new Headers();
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }
    try {
        headers = applyBffWorkspaceScope(request, headers);
    } catch {
        return NextResponse.json({ error: 'Invalid workspace scope' }, { status: 400 });
    }

    // Appended, not set: a filter with several values repeats its name.
    const upstreamParams = new URLSearchParams();
    request.nextUrl.searchParams.forEach((value, key) => {
        if (ALLOWED_PARAMS.has(key)) {
            upstreamParams.append(key, value);
        }
    });

    const response = await fetch(`${API_URL}/runs/export?${upstreamParams.toString()}`, {
        method: 'GET',
        headers,
        cache: 'no-store',
    });

    if (!response.ok || !response.body) {
        const status = response.ok ? 502 : response.status;
        return NextResponse.json(await refusalOf(response), { status });
    }

    return new Response(response.body, {
        status: 200,
        headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': safeDisposition(response.headers.get('content-disposition')),
            'Cache-Control': 'no-store',
        },
    });
}
