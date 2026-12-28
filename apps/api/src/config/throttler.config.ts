import { Logger, SetMetadata } from '@nestjs/common';
import type { ThrottlerOptions, ThrottlerStorage } from '@nestjs/throttler';

export const CONFIGURED_THROTTLE = Symbol('requireConfiguredThrottle');
export const RequireConfiguredThrottle = () => SetMetadata(CONFIGURED_THROTTLE, true);

interface ApiThrottlerConfig {
    throttlers: ThrottlerOptions[];
    storage?: ThrottlerStorage;
    sharedStorageRequested?: true;
}

/**
 * H-17 / H-18 — distributed throttler config with optional Redis backend.
 *
 * **Default (no env set):** in-memory throttler. Fine for single-replica
 * dev / preview, but in a 2+ replica cluster each pod tracks its own
 * counters, so per-endpoint limits effectively multiply by replica count.
 *
 * **`THROTTLER_REDIS_URL` set:** every replica reads/writes the same Redis
 * counters, so a 5/hour limit means 5/hour cluster-wide regardless of pod
 * count. When initialization fails, routes marked with
 * `@RequireConfiguredThrottle()` reject requests. Other routes keep
 * their existing per-process limits.
 *
 * Operators can also tune each tier via env to tighten under attack
 * without redeploying:
 *   THROTTLER_SHORT_TTL_MS / THROTTLER_SHORT_LIMIT
 *   THROTTLER_MEDIUM_TTL_MS / THROTTLER_MEDIUM_LIMIT
 *   THROTTLER_LONG_TTL_MS / THROTTLER_LONG_LIMIT
 */

function envNum(key: string, fallback: number): number {
    const v = process.env[key];
    if (!v) return fallback;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const throttlerConfig = {
    throttlers: [
        {
            name: 'short',
            ttl: envNum('THROTTLER_SHORT_TTL_MS', 1000),
            limit: envNum('THROTTLER_SHORT_LIMIT', 50),
        },
        {
            name: 'medium',
            ttl: envNum('THROTTLER_MEDIUM_TTL_MS', 10_000),
            limit: envNum('THROTTLER_MEDIUM_LIMIT', 300),
        },
        {
            name: 'long',
            ttl: envNum('THROTTLER_LONG_TTL_MS', 60_000),
            limit: envNum('THROTTLER_LONG_LIMIT', 1000),
        },
    ],
} satisfies ApiThrottlerConfig;

// Record the operator's choice at boot even if the package or its constructor fails.
export async function buildThrottlerConfig(): Promise<ApiThrottlerConfig> {
    const redisUrl = process.env.THROTTLER_REDIS_URL?.trim();
    if (!redisUrl) return throttlerConfig;

    const shared: ApiThrottlerConfig = { ...throttlerConfig, sharedStorageRequested: true };
    try {
        const { ThrottlerStorageRedisService } = await import('@nest-lab/throttler-storage-redis');
        const storage = new ThrottlerStorageRedisService(redisUrl);
        // Without an error listener the driver prints the raw stack. Warn once per outage.
        let warned = false;
        storage.redis.on('error', () => {
            if (warned) return;
            warned = true;
            Logger.warn('Shared request counter connection unavailable.', 'Throttler');
        });
        storage.redis.on('ready', () => {
            warned = false;
        });
        return { ...shared, storage };
    } catch {
        // The driver exception may contain a connection string or credentials.
        Logger.warn(
            'Shared storage unavailable. Routes requiring it are blocked. Other routes use local limits.',
            'Throttler',
        );
        return shared;
    }
}
