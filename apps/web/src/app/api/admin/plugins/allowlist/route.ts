import { bffProxy } from '@/lib/api/bff-proxy';
import { ALLOWLIST_SCOPE, passToAllowlist } from './pass-to-allowlist';

/** Proxy for "Add to allowlist" (`AllowlistManager`). */
export const POST = bffProxy(passToAllowlist, ALLOWLIST_SCOPE);
