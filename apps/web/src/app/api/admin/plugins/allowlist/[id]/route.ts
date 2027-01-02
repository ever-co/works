import { bffProxy, type ScopedBffRequest } from '@/lib/api/bff-proxy';
import { ALLOWLIST_SCOPE, passToAllowlistEntry } from '../pass-to-allowlist';

type RouteContext = { params: Promise<{ id: string }> };

async function passEntry(scoped: ScopedBffRequest, { params }: RouteContext): Promise<Response> {
    const { id } = await params;
    return passToAllowlistEntry(scoped, id);
}

/** Proxy for switching an entry on or off (`AllowlistManager`). */
export const PATCH = bffProxy<RouteContext>(passEntry, ALLOWLIST_SCOPE);

/** Proxy for "Remove" (`AllowlistManager`). */
export const DELETE = bffProxy<RouteContext>(passEntry, ALLOWLIST_SCOPE);
