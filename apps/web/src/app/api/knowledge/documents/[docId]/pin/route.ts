import { bffProxy } from '@/lib/api/bff-proxy';
import { relayKnowledge } from '../../../proxy';

type RouteContext = { params: Promise<{ docId: string }> };

/** Proxy — `POST /api/knowledge/documents/:docId/pin`, for the signed-in person only. */
export const POST = bffProxy<RouteContext>(async (scoped, { params }) => {
    const { docId } = await params;
    return relayKnowledge(scoped, `/knowledge/documents/${encodeURIComponent(docId)}/pin`, {
        method: 'POST',
    });
});

/** Proxy — `DELETE /api/knowledge/documents/:docId/pin`. */
export const DELETE = bffProxy<RouteContext>(async (scoped, { params }) => {
    const { docId } = await params;
    return relayKnowledge(scoped, `/knowledge/documents/${encodeURIComponent(docId)}/pin`, {
        method: 'DELETE',
    });
});
