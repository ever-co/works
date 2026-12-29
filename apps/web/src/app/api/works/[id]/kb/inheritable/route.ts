import { NextRequest, NextResponse } from 'next/server';
import { API_URL } from '@/lib/constants';
import { getAuthAccessCookie } from '@/lib/auth/cookies';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Read-only proxy for `GET /api/works/:id/kb/inheritable`: the documents of the
 * Organization that apply to this Work, next to the Work's own documents that
 * replace one of them. The workbench tree asks for it from the browser, like
 * the document list (`../documents`).
 *
 * No `orgId` is sent: the API takes the Organization from the Work itself. The
 * search of the tree (`q`, `searchBody`) is passed on.
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
    const { id } = await params;
    const token = await getAuthAccessCookie();

    const headers = new Headers();
    headers.set('Accept', 'application/json');
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const search = searchOf(request.nextUrl.searchParams);
    const upstream = await fetch(
        `${API_URL}/works/${encodeURIComponent(id)}/kb/inheritable${search}`,
        {
            method: 'GET',
            headers,
            cache: 'no-store',
        },
    );

    if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        const contentType = upstream.headers.get('content-type') ?? 'application/json';
        return new Response(text, {
            status: upstream.status,
            headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' },
        });
    }

    const body = await upstream.json().catch(() => null);
    return NextResponse.json(body ?? [], { status: 200 });
}

function searchOf(asked: URLSearchParams): string {
    const q = asked.get('q');
    if (!q) return '';
    const passed = new URLSearchParams({ q });
    const searchBody = asked.get('searchBody');
    if (searchBody) passed.set('searchBody', searchBody);
    return `?${passed}`;
}
