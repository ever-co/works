import { Test } from '@nestjs/testing';
import { CACHE_MANAGER, CacheModule, type Cache } from '@nestjs/cache-manager';
import { TypeORMKeyvAdapter } from './typeorm-keyv.adapter';

/**
 * Where the store ends up inside the cache manager Nest builds.
 *
 * `CacheFactory.TypeORM` hands `@nestjs/cache-manager` a `TypeORMKeyvAdapter` as
 * a store. Nest wraps it in a Keyv instance and passes that to cache-manager's
 * `createCache`, so the object injected as `CACHE_MANAGER` is NOT the adapter:
 * it has no `cleanExpired()`. The API reaches the adapter's `cleanExpired()`
 * through `cache.stores[n].store`
 * (`apps/api/src/trigger/cache-manager.remote.ts`), which is how the
 * `app-health-poll` tick sweeps expired rows.
 *
 * That path belongs to two other packages, so it is pinned here against the
 * real ones (this file mocks nothing): an upgrade that moved the store would
 * otherwise bring back the refused sweep with every spec still green.
 */
describe('the cache manager built from a TypeORMKeyvAdapter store', () => {
    async function buildCache() {
        const repository = { delete: jest.fn(async () => ({ affected: 2 })) };
        const adapter = new TypeORMKeyvAdapter({ repository: repository as never });
        const moduleRef = await Test.createTestingModule({
            imports: [CacheModule.register({ stores: [adapter as never] })],
        }).compile();
        const cache = moduleRef.get<Cache>(CACHE_MANAGER);
        return { adapter, cache, repository, moduleRef };
    }

    it('does not have cleanExpired() itself', async () => {
        const { cache, moduleRef } = await buildCache();

        expect((cache as unknown as { cleanExpired?: unknown }).cleanExpired).toBeUndefined();

        await moduleRef.close();
    });

    it('exposes the adapter as stores[0].store, with a cleanExpired() that sweeps', async () => {
        const { adapter, cache, repository, moduleRef } = await buildCache();

        expect(cache.stores).toHaveLength(1);
        const store = (cache.stores[0] as unknown as { store: unknown }).store;
        expect(store).toBe(adapter);

        await expect((store as TypeORMKeyvAdapter).cleanExpired()).resolves.toBe(2);
        expect(repository.delete).toHaveBeenCalledTimes(1);

        await moduleRef.close();
    });
});
