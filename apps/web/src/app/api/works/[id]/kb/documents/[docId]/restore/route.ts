import { NextRequest } from 'next/server';
import { API_URL } from '@/lib/constants';
import { getAuthAccessCookie } from '@/lib/auth/cookies';
import { encodeAddressPart } from '@/lib/utils/address-part';

type RouteContext = { params: Promise<{ id: string; docId: string }> };

function restoreAddress(workId: string, docId: string): string | null {
    try {
        const work = encodeAddressPart(workId);
        const document = encodeAddressPart(docId);
        return `${API_URL}/works/${work}/kb/documents/${document}/restore`;
    } catch {
        return null;
    }
}

/**
 * Proxy for "Restore" in the Git history of a document (`KbGitHistoryModal`).
 *
 * The API decides who may restore and what a lock allows, so its status and its reason go back to
 * the page unchanged.
 *
 * `POST /api/works/:id/kb/documents/:docId/restore`
 *   body  → `{ commitSha: string }`
 *   200   → the restored `KbDocumentBodyDto`
 */
export async function POST(request: NextRequest, { params }: RouteContext) {
    const { id, docId } = await params;
    const address = restoreAddress(id, docId);
    if (!address) return Response.json({ message: 'Not found' }, { status: 404 });

    const token = await getAuthAccessCookie();
    const headers = new Headers();
    headers.set('Accept', 'application/json');
    headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);

    const body = await request.text();
    const upstream = await fetch(address, { method: 'POST', headers, body, cache: 'no-store' });

    return new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
            'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
            'Cache-Control': 'no-store',
        },
    });
}
