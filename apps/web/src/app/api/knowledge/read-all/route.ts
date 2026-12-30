import { bffProxy } from '@/lib/api/bff-proxy';
import { relayKnowledge } from '../proxy';

/**
 * Proxy — `POST /api/knowledge/read-all`. Marks a shared folder with
 * everything below it, `unfiled`, or the whole library as read for the
 * signed-in person; the answer carries what its undo needs.
 */
export const POST = bffProxy((scoped) =>
    relayKnowledge(scoped, '/knowledge/read-all', { method: 'POST', withBody: true }),
);
