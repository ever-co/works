import { isIP } from 'node:net';

/**
 * EW-719: resolve how many reverse-proxy hops Express should trust when
 * deriving the client IP from `X-Forwarded-For`.
 *
 * The API runs behind an nginx ingress. Without `app.set('trust proxy', n)`
 * Express reports the ingress socket address as `req.ip` for every request and
 * leaves `req.ips` empty, so the per-IP rate limiter (`UserAwareThrottlerGuard`
 * → `getTracker`) collapses every anonymous client into ONE pod-wide bucket.
 * Setting the hop count makes Express skip the trailing `n` proxy addresses in
 * `X-Forwarded-For` and expose the real client IP as `req.ip`, restoring
 * per-client throttling.
 *
 * The hop count is operator-supplied (`TRUST_PROXY_HOPS`), so it must be
 * sanitised: a numeric value is honoured; anything missing or malformed falls
 * back to the documented default of one hop (the standard single nginx → pod
 * topology); negative values clamp to 0 (trust nobody — the safe, fail-closed
 * floor that keeps Express reading the direct socket IP rather than blindly
 * trusting a spoofable header).
 */

/** Documented default: a single nginx → pod hop. */
export const DEFAULT_TRUST_PROXY_HOPS = 1;

/**
 * Resolve the number of proxy hops to trust from the environment.
 *
 * - numeric `TRUST_PROXY_HOPS` (e.g. "2")  → that integer value
 * - missing / empty / non-numeric ("foo")  → {@link DEFAULT_TRUST_PROXY_HOPS}
 * - negative ("-3")                          → clamped to 0 (trust nobody)
 *
 * Fractional values are floored to the nearest integer (Express expects an
 * integer hop count). The return is always a finite, non-negative integer.
 */
export function resolveTrustProxyHops(
    env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): number {
    const raw = env.TRUST_PROXY_HOPS;

    // Missing or blank → documented default.
    if (raw === undefined || raw.trim() === '') {
        return DEFAULT_TRUST_PROXY_HOPS;
    }

    // Strictly an integer (optionally signed). Reject anything else
    // ("foo", "2hops", "1.5", "") so a typo can't silently widen trust.
    const trimmed = raw.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) {
        return DEFAULT_TRUST_PROXY_HOPS;
    }

    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) {
        return DEFAULT_TRUST_PROXY_HOPS;
    }

    // Clamp negatives to 0 — fail closed (trust no proxy) rather than letting a
    // bad value disable the limit by trusting the spoofable header chain.
    return parsed < 0 ? 0 : parsed;
}

/**
 * `ip` as its /24 (IPv4) or /48 (IPv6) network, for logs and telemetry that must not hold a
 * visitor's full address; `null` when it is no address.
 */
export function addressPrefix(ip: string | null): string | null {
    if (!ip) return null;
    if (ip.includes('.')) {
        const parts = ip.split('.');
        if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
        return null;
    }
    // IPv6: the first 3 hextets, the rest is dropped.
    const hextets = ip.split(':');
    if (hextets.length >= 3) return `${hextets[0]}:${hextets[1]}:${hextets[2]}::/48`;
    return null;
}

const IPV6_GROUPS = 8;
const IPV6_NETWORK_GROUPS = 4;

/** The eight groups of an IPv6 address, without leading zeros, in lower case. */
function ipv6Groups(address: string): string[] {
    // `URL` writes every spelling of one address the same way, and a dotted end as two groups.
    const plain = new URL(`http://[${address}]`).hostname.slice(1, -1);
    const [before, after] = plain.split('::');
    const head = before ? before.split(':') : [];
    const tail = after ? after.split(':') : [];
    const missing = IPV6_GROUPS - head.length - tail.length;
    return [...head, ...Array<string>(missing).fill('0'), ...tail];
}

/** The IPv4 address inside `::ffff:0:0/96`, or `null` when the groups hold none. */
function mappedIPv4(groups: string[]): string | null {
    const isMapped = groups.slice(0, 5).every((group) => group === '0') && groups[5] === 'ffff';
    if (!isMapped) return null;
    const [high, low] = groups.slice(6).map((group) => Number.parseInt(group, 16));
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/**
 * The address as a limit per visitor counts it: an IPv4 address as it is, also when it is written
 * as IPv6, and an IPv6 address as its /64. One IPv6 line has a whole /64 to itself and changes the
 * rest of its address on its own. Text that is no address stays as it is.
 */
export function visitorNetwork(address: string): string {
    const plain = address.trim().replace(/%.*$/, '');
    if (isIP(plain) !== 6) return plain;
    const groups = ipv6Groups(plain);
    return mappedIPv4(groups) ?? `${groups.slice(0, IPV6_NETWORK_GROUPS).join(':')}::/64`;
}

/**
 * The client address of a request, as the throttler (`UserAwareThrottlerGuard.getTracker`)
 * keys it: `req.ip`, which Express resolves through `trust proxy` ({@link resolveTrustProxyHops},
 * counted from the right of the `X-Forwarded-For` chain, where the ingress appended the real
 * peer), else the socket address. Never the header itself: its left-most entry is whatever the
 * client sent, so trusting it would let a caller name any address. `null` when there is none.
 */
export function trustedClientIp(req: {
    ip?: unknown;
    socket?: { remoteAddress?: unknown } | null;
}): string | null {
    if (typeof req.ip === 'string' && req.ip) return req.ip;
    const socketAddress = req.socket?.remoteAddress;
    return typeof socketAddress === 'string' && socketAddress ? socketAddress : null;
}
