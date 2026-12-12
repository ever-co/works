import type { Cache } from '@ever-works/agent/cache';

/**
 * The `CacheManager` remote target: what the Trigger.dev worker reaches when it
 * calls its `CACHE_MANAGER` (a remote proxy, `TriggerRemoteCacheModule`) over
 * the internal RPC (`/internal/trigger/remote/call`).
 *
 * It is the API's cache manager, plus one method the cache manager does not
 * have: **`cleanExpired()`**.
 *
 * ## Why the method has to be added here
 *
 * `app-health-poll` calls `cleanExpired()` every minute (APW-06 plan §9.2: "the
 * tick also calls the cache adapter's `cleanExpired()`, so a cached log tail
 * never outlives 5 min + 60 s"). That method is `TypeORMKeyvAdapter`'s. The
 * object injected as `CACHE_MANAGER` is not the adapter: `@nestjs/cache-manager`
 * wraps each store in a Keyv instance and hands those to cache-manager's
 * `createCache`, whose result has `get`, `set`, `del`, `clear`, `wrap` and so
 * on, and no `cleanExpired`. The controller derives each target's allow-list
 * from the methods the target really has, so the call was refused with `Method
 * not in allow-list for CacheManager: cleanExpired` and nothing ever swept the
 * table: an expired row was only deleted when something read its key again.
 *
 * ## What the method does, and why it is safe to publish
 *
 * It calls `cleanExpired()` on every store behind the cache manager that has
 * one and answers the number of rows deleted. The adapter deletes every
 * `cache_entries` row whose `expiresAt` is in the past, in every namespace.
 * That table is shared (the cache, `DistributedTaskLockService`'s locks, and
 * the services that keep their own rows there), and every one of them already
 * treats an expired row as absent: reads filter on `expiresAt`, and a lock or
 * claim deletes its own expired row before it inserts. A row with no expiry
 * (`expiresAt` null) is never matched.
 *
 * It widens nothing: a caller of this channel can already `clear()` the whole
 * cache namespace and `del()` any key. It takes no argument, so nothing a
 * caller sends reaches a store.
 *
 * A cache with no such store (the in-memory one) is returned as it is, so the
 * call is refused by name there instead of answering a sweep that did not
 * happen.
 */
export function cacheManagerRemoteTarget(cache: Cache): object {
    const sweepers = expiredEntrySweepers(cache);
    if (sweepers.length === 0) return cache;

    // The cache manager stays the prototype, so every method it has is still
    // derived into the allow-list and called as before; `cleanExpired` is the
    // one own member.
    const target = Object.create(cache) as Record<string, unknown>;
    target.cleanExpired = async (): Promise<number> => {
        let expired = 0;
        for (const sweeper of sweepers) {
            const count = await sweeper.cleanExpired();
            if (typeof count === 'number' && Number.isFinite(count)) expired += count;
        }
        return expired;
    };
    return target;
}

/** A store that can delete its own expired entries. `TypeORMKeyvAdapter` is the one today. */
interface ExpiredEntrySweeper {
    cleanExpired(): Promise<number>;
}

/** One entry of `cache.stores` (a Keyv instance), as far as this file reads it. */
type WrappedStore = { store?: Partial<ExpiredEntrySweeper> | null } | null | undefined;

/**
 * The stores behind a cache manager that can sweep, each once.
 *
 * `cache.stores` is cache-manager's list of Keyv instances, and a Keyv instance
 * exposes the store it wraps as `store`. Read defensively: a cache built another
 * way (a test double, a Cacheable instance) simply has no sweeper.
 */
function expiredEntrySweepers(cache: Cache): ExpiredEntrySweeper[] {
    const stores: unknown = (cache as { stores?: unknown } | null | undefined)?.stores;
    if (!Array.isArray(stores)) return [];

    const sweepers: ExpiredEntrySweeper[] = [];
    for (const wrapped of stores as WrappedStore[]) {
        const store = wrapped?.store;
        if (!store || typeof store.cleanExpired !== 'function') continue;
        const sweeper = store as ExpiredEntrySweeper;
        if (!sweepers.includes(sweeper)) sweepers.push(sweeper);
    }
    return sweepers;
}
