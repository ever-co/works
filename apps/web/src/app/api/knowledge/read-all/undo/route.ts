import { bffProxy } from '@/lib/api/bff-proxy';
import { relayKnowledge } from '../../proxy';

/** Proxy — `POST /api/knowledge/read-all/undo`. Takes a folder mark back. */
export const POST = bffProxy((scoped) =>
    relayKnowledge(scoped, '/knowledge/read-all/undo', { method: 'POST', withBody: true }),
);
