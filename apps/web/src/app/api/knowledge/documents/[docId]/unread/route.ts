import { bffProxy } from '@/lib/api/bff-proxy';
import { relayKnowledge } from '../../../proxy';

type RouteContext = { params: Promise<{ docId: string }> };

/**
 * Proxy — `POST /api/knowledge/documents/:docId/unread`. Marks the document
 * as unread for the signed-in person.
 */
export const POST = bffProxy<RouteContext>(async (scoped, { params }) => {
    const { docId } = await params;
    return relayKnowledge(scoped, `/knowledge/documents/${encodeURIComponent(docId)}/unread`, {
        method: 'POST',
    });
});
