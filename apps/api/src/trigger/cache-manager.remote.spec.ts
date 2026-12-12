import type { Cache } from '@ever-works/agent/cache';
import { cacheManagerRemoteTarget } from './cache-manager.remote';

/**
 * The `CacheManager` remote target (`cache-manager.remote.ts`).
 *
 * The cache double below has the shape `@nestjs/cache-manager` builds: the
 * object cache-manager's `createCache` returns (own methods, `stores` a list of
 * Keyv instances), each Keyv exposing the store it wraps as `store`.
 * `packages/agent/src/cache/cache-manager-store-shape.spec.ts` pins that shape
 * against the real packages, so a dependency that moved the store would redden
 * there instead of quietly bringing the refusal back.
 */

/** A store with `cleanExpired`, as `TypeORMKeyvAdapter` has. */
function sweepingStore(expired: number | (() => Promise<number>)) {
    return {
        cleanExpired: jest.fn(typeof expired === 'function' ? expired : async () => expired),
    };
}

/** The cache manager as Nest hands it over, built around the given stores. */
function cacheOver(...stores: unknown[]) {
    const cache = {
        get: jest.fn(async (key: string) => `value:${key}`),
        set: jest.fn(async () => undefined),
        del: jest.fn(async () => true),
        clear: jest.fn(async () => true),
        stores: stores.map((store) => ({ store })),
    };
    return cache as typeof cache & Cache;
}

describe('cacheManagerRemoteTarget', () => {
    it('adds cleanExpired() over a store that has one and answers the rows it deleted', async () => {
        const store = sweepingStore(4);
        const target = cacheManagerRemoteTarget(cacheOver(store)) as {
            cleanExpired: () => Promise<number>;
        };

        await expect(target.cleanExpired()).resolves.toBe(4);
        expect(store.cleanExpired).toHaveBeenCalledTimes(1);
        expect(store.cleanExpired).toHaveBeenCalledWith();
    });

    it('never passes an argument on to a store', async () => {
        const store = sweepingStore(0);
        const target = cacheManagerRemoteTarget(cacheOver(store)) as {
            cleanExpired: (...args: unknown[]) => Promise<number>;
        };

        await target.cleanExpired({ expiresAt: 0 }, 'cache_entries');

        expect(store.cleanExpired).toHaveBeenCalledWith();
    });

    it('sums over every store that can sweep, skips the ones that cannot, and sweeps a shared store once', async () => {
        const first = sweepingStore(2);
        const second = sweepingStore(5);
        const cache = cacheOver(first, new Map(), second, first, null);
        const target = cacheManagerRemoteTarget(cache) as { cleanExpired: () => Promise<number> };

        await expect(target.cleanExpired()).resolves.toBe(7);
        expect(first.cleanExpired).toHaveBeenCalledTimes(1);
        expect(second.cleanExpired).toHaveBeenCalledTimes(1);
    });

    it('counts a store that answers something other than a number as zero', async () => {
        const odd = sweepingStore(async () => undefined as unknown as number);
        const target = cacheManagerRemoteTarget(cacheOver(odd, sweepingStore(3))) as {
            cleanExpired: () => Promise<number>;
        };

        await expect(target.cleanExpired()).resolves.toBe(3);
    });

    it('keeps every cache-manager method reachable, on the same cache', async () => {
        const cache = cacheOver(sweepingStore(0));
        const target = cacheManagerRemoteTarget(cache) as unknown as typeof cache;

        expect(target).not.toBe(cache);
        expect(Object.getPrototypeOf(target)).toBe(cache);
        // `cleanExpired` is the one own member; everything else is the cache's.
        expect(Object.getOwnPropertyNames(target)).toEqual(['cleanExpired']);
        await expect(target.get('k')).resolves.toBe('value:k');
        expect(cache.get).toHaveBeenCalledWith('k');
    });

    it.each([
        ['an in-memory store', () => cacheOver(new Map())],
        ['no store list', () => ({ get: jest.fn() }) as unknown as Cache],
        ['a store list that is not a list', () => ({ stores: 'none' }) as unknown as Cache],
        ['a cache that is not there', () => undefined as unknown as Cache],
    ])(
        'returns the cache as it is when it has %s, so the call stays refused by name',
        (_, build) => {
            const cache = build();

            const target = cacheManagerRemoteTarget(cache);

            expect(target).toBe(cache);
            expect(
                (target as { cleanExpired?: unknown } | undefined)?.cleanExpired,
            ).toBeUndefined();
        },
    );
});
