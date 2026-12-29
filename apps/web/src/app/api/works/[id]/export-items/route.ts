import { NextRequest, NextResponse } from 'next/server';
import { API_URL } from '@/lib/constants';
import { getAuthAccessCookie } from '@/lib/auth/cookies';
import { ITEMS_UNAVAILABLE, readItemFileRefusal } from '@/lib/works/items-unavailable.shared';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Proxies `GET /api/works/[id]/export-items?format=csv|xlsx` from the browser
 * to the NestJS API server-side, attaching the session token from the
 * `auth-access` cookie. The upstream response body (CSV text or XLSX bytes)
 * is streamed straight through so binary downloads work without buffering.
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
    const { id } = await params;
    const token = await getAuthAccessCookie();

    const headers = new Headers();
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const upstream = await fetch(`${API_URL}/works/${id}/export-items${request.nextUrl.search}`, {
        method: 'GET',
        headers,
        cache: 'no-store',
    });

    if (!upstream.ok) {
        const detail = await upstream.text().catch(() => '');
        // Security: suppress raw upstream error body for 5xx responses to avoid leaking stack traces,
        // internal service names, or DB error messages; only forward sanitized detail for 4xx.
        const isServerFailure = upstream.status >= 500;
        const safeDetail = isServerFailure ? undefined : detail;
        const { message, code } = readItemFileRefusal(detail);
        return NextResponse.json(
            {
                error: 'Item export failed',
                detail: safeDetail,
                message: isServerFailure ? undefined : message,
                code: code === ITEMS_UNAVAILABLE ? code : undefined,
            },
            { status: upstream.status || 500 },
        );
    }

    return new Response(upstream.body, {
        status: 200,
        headers: {
            'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
            'Content-Disposition': upstream.headers.get('content-disposition') ?? 'attachment',
            'Cache-Control': 'no-store',
        },
    });
}
