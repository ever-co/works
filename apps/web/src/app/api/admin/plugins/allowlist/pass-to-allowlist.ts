import { API_URL } from '@/lib/constants';
import { encodeAddressPart } from '@/lib/utils/address-part';
import type { BffProxyOptions, ScopedBffRequest } from '@/lib/api/bff-proxy';

/** The allowlist belongs to the installation, so no Organization is named in the request. */
export const ALLOWLIST_SCOPE: BffProxyOptions = {
    scope: 'none',
    reason: 'The plugin allowlist is one list for the whole installation.',
};

/** The address of an entry in the API, or null for an id like `..` that would lead elsewhere. */
function entryAddress(id: string): string | null {
    try {
        return `${API_URL}/admin/plugins/allowlist/${encodeAddressPart(id)}`;
    } catch {
        return null;
    }
}

function isSentAsJson(request: ScopedBffRequest['request']): boolean {
    const contentType = request.headers.get('content-type') ?? '';
    const [mediaType] = contentType.split(';');
    return mediaType.trim().toLowerCase() === 'application/json';
}

/**
 * Hands a change of the plugin allowlist on to the API. Only the API decides who may make it, so
 * its status and its reason go back to the page as they are.
 */
async function passOn(address: string, { request, headers }: ScopedBffRequest): Promise<Response> {
    const body = await request.text();
    if (body && !isSentAsJson(request)) {
        return Response.json({ message: 'This address takes JSON only' }, { status: 415 });
    }

    headers.set('Accept', 'application/json');
    headers.set('Content-Type', 'application/json');
    const upstream = await fetch(address, {
        method: request.method,
        headers,
        body: body || undefined,
        cache: 'no-store',
    });

    const text = await upstream.text();
    return new Response(text || null, {
        status: upstream.status,
        headers: {
            'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
            'Cache-Control': 'no-store',
        },
    });
}

export function passToAllowlist(scoped: ScopedBffRequest): Promise<Response> {
    return passOn(`${API_URL}/admin/plugins/allowlist`, scoped);
}

export async function passToAllowlistEntry(
    scoped: ScopedBffRequest,
    id: string,
): Promise<Response> {
    const address = entryAddress(id);
    if (!address) return Response.json({ message: 'Not found' }, { status: 404 });
    return passOn(address, scoped);
}
