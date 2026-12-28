import { bffProxy } from '@/lib/api/bff-proxy';
import { relayKnowledge } from '../../../proxy';

type RouteContext = { params: Promise<{ docId: string }> };

/**
 * Proxy — `POST /api/knowledge/documents/:docId/read`. Marks the document as
 * read for the signed-in person, at the `revision` in the body.
 */
export const POST = bffProxy<RouteContext>(async (scoped, { params }) => {
    const { docId } = await params;
    return relayKnowledge(scoped, `/knowledge/documents/${encodeURIComponent(docId)}/read`, {
        method: 'POST',
        withBody: true,
    });
});
