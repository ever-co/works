import { NextRequest, NextResponse } from 'next/server';
import { applyBffWorkspaceScopeFromNavigation } from '@/lib/api/bff-scope';
import { getAuthAccessCookie } from '@/lib/auth/cookies';
import { API_URL } from '@/lib/constants';

/**
 * The file of a workspace backup (`GET /api/account/backups/:id/download`), as a plain browser
 * download. The archive can be several gigabytes, so the upstream body is piped through and never
 * read into memory. `token` is the short-lived link the API minted for this backup; the workspace
 * travels as `?scope=`, because a download cannot carry a header, and is consumed here.
 */

// Security: used when the upstream name is missing or unusable; never a value of the caller.
const FALLBACK_DISPOSITION = 'attachment; filename="everworks-backup.zip"';

/** Upstream headers a download needs, copied only when they are set. */
const PASSED_ON = ['content-length', 'x-checksum-sha256'] as const;

function downloadHeaders(upstream: Headers): Headers {
    const name = upstream.get('content-disposition');
    const isNameUsable = name !== null && !/[\r\n]/.test(name);
    const headers = new Headers({
        'Content-Type': 'application/zip',
        'Content-Disposition': isNameUsable ? name : FALLBACK_DISPOSITION,
        'Cache-Control': 'no-store',
    });

    // `fetch` hands over the unpacked bytes, so the length of a packed answer would be wrong.
    if (upstream.has('content-encoding')) return headers;

    for (const header of PASSED_ON) {
        const value = upstream.get(header);
        if (value !== null) headers.set(header, value);
    }
    return headers;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const accessToken = await getAuthAccessCookie();

    let headers = new Headers();
    if (accessToken) {
        headers.set('Authorization', `Bearer ${accessToken}`);
    }
    try {
        headers = applyBffWorkspaceScopeFromNavigation(request, headers);
    } catch {
        return NextResponse.json({ error: 'Invalid workspace scope' }, { status: 400 });
    }

    const linkToken = request.nextUrl.searchParams.get('token') ?? '';
    const search = new URLSearchParams({ token: linkToken });
    const response = await fetch(
        `${API_URL}/account/backups/${encodeURIComponent(id)}/download?${search}`,
        { method: 'GET', headers, cache: 'no-store' },
    );

    if (!response.ok || !response.body) {
        const status = response.ok ? 502 : response.status;
        return NextResponse.json({ error: 'Failed to download the backup' }, { status });
    }

    return new Response(response.body, {
        status: 200,
        headers: downloadHeaders(response.headers),
    });
}
