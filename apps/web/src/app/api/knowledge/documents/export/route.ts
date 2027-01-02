import { bffProxy } from '@/lib/api/bff-proxy';
import { relayKnowledge } from '../../proxy';

/**
 * Proxy: `POST /api/knowledge/documents/export` (up to 25 picked documents, or
 * one shared folder, as a `.zip`).
 *
 * The archive is relayed as a stream with its file name, and `X-Export-Missing`
 * says how many documents it could not include.
 */
export const POST = bffProxy((scoped) =>
    relayKnowledge(scoped, '/knowledge/documents/export', { method: 'POST', withBody: true }),
);
