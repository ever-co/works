import { bffProxy, type ScopedBffRequest } from '@/lib/api/bff-proxy';
import { API_URL } from '@/lib/constants';
import { encodeAddressPart } from '@/lib/utils/address-part';

type RouteContext = { params: Promise<{ source: string }> };

/** The address in the API, or null for a source like `..` that would lead elsewhere. */
function apiAddress(source: string): string | null {
    try {
        return `${API_URL}/ingest/sources/${encodeAddressPart(source)}/backfill`;
    } catch {
        return null;
    }
}

async function passOn(
    { request, headers }: ScopedBffRequest,
    { params }: RouteContext,
): Promise<Response> {
    const { source } = await params;
    const address = apiAddress(source);
    if (!address) return Response.json({ message: 'Not found' }, { status: 404 });

    const body = await request.text();
    headers.set('Accept', 'application/json');
    headers.set('Content-Type', 'application/json');
    const upstream = await fetch(address, {
        method: request.method,
        headers,
        body: body || undefined,
        cache: 'no-store',
    });

    return new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
            'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
            'Cache-Control': 'no-store',
        },
    });
}

/** Whether a connected source can bring in older items (`BringInOlderItems`). */
export const GET = bffProxy<RouteContext>(passOn);

/**
 * Brings them in (`BringInOlderItems`). A run takes up to a minute: as a server action it would hold
 * back every other action of the page, such as saving the settings right above.
 */
export const POST = bffProxy<RouteContext>(passOn);
