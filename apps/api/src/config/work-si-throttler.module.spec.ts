import 'reflect-metadata';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Test } from '@nestjs/testing';
import { getOptionsToken, getStorageToken, ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { Redis } from 'ioredis';
import { buildThrottlerConfig, RequireConfiguredThrottle } from './throttler.config';
import { UserAwareThrottlerGuard } from './user-aware-throttler.guard';

class HostedRequest {
    @RequireConfiguredThrottle()
    handle() {
        return 'accepted';
    }

    local() {
        return 'local';
    }
}

async function createModule() {
    jest.replaceProperty(process, 'env', {
        NODE_ENV: 'test',
        THROTTLER_REDIS_URL: 'redis://127.0.0.1:0/0?lazyConnect=true',
    });
    const warning = jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
        imports: [ThrottlerModule.forRootAsync({ useFactory: () => buildThrottlerConfig() })],
        providers: [UserAwareThrottlerGuard],
    }).compile();
    return { moduleRef, warning };
}

function request(action: keyof HostedRequest) {
    // Nest reads metadata from the original decorated method, so keep its identity.
    const handler = Reflect.get(HostedRequest.prototype, action);
    return new ExecutionContextHost(
        [
            { ip: '192.0.2.1', headers: {} },
            { header: jest.fn(), setHeader: jest.fn() },
        ],
        HostedRequest,
        handler,
    );
}

afterEach(() => {
    jest.restoreAllMocks();
});

it('injects the installed shared counter into the global guard without a Redis connection', async () => {
    // Defer all I/O and independently trap any attempted connection.
    const connect = jest.spyOn(Redis.prototype, 'connect').mockResolvedValue(undefined);
    const { moduleRef, warning } = await createModule();
    try {
        const options =
            moduleRef.get<Awaited<ReturnType<typeof buildThrottlerConfig>>>(getOptionsToken());
        const storage = moduleRef.get<ThrottlerStorageRedisService>(getStorageToken());
        expect(options.storage).toBe(storage);
        expect(storage).toBeInstanceOf(ThrottlerStorageRedisService);
        expect(typeof storage.redis.on).toBe('function');
        expect(storage.redis).toBeInstanceOf(Redis);
        expect(storage.redis.status).toBe('wait');
        expect(warning).not.toHaveBeenCalled();
        storage.redis.emit('error', new Error('synthetic outage'));
        storage.redis.emit('error', new Error('repeated outage'));
        expect(warning).toHaveBeenCalledTimes(1);
        storage.redis.emit('ready');
        storage.redis.emit('error', new Error('another outage'));
        expect(warning).toHaveBeenCalledTimes(2);

        // Only the wire call is replaced. Run the actual adapter, key generation and result parser.
        const call = jest.fn().mockResolvedValue([1, 1000, 0, 0]);
        Object.defineProperty(storage.redis, 'call', { value: call, configurable: true });
        const guard = moduleRef.get(UserAwareThrottlerGuard);
        await expect(guard.canActivate(request('handle'))).resolves.toBe(true);
        expect(call).toHaveBeenCalledTimes(3);
        expect(call.mock.calls.map((args) => args[5])).toEqual(['short', 'medium', 'long']);
        expect(connect).not.toHaveBeenCalled();
    } finally {
        await moduleRef.close();
    }
});

it('boots with local counters for ordinary routes and rejects hosted actions when the driver cannot load', async () => {
    jest.doMock('@nest-lab/throttler-storage-redis', () => {
        throw new Error('simulated missing adapter');
    });
    try {
        const { moduleRef, warning } = await createModule();
        try {
            const options =
                moduleRef.get<Awaited<ReturnType<typeof buildThrottlerConfig>>>(getOptionsToken());
            expect(options.sharedStorageRequested).toBe(true);
            expect(options.storage).toBeUndefined();
            expect(warning).toHaveBeenCalledTimes(1);
            const guard = moduleRef.get(UserAwareThrottlerGuard);
            await expect(guard.canActivate(request('handle'))).rejects.toBeInstanceOf(
                ServiceUnavailableException,
            );
            await expect(guard.canActivate(request('local'))).resolves.toBe(true);
        } finally {
            await moduleRef.close();
        }
    } finally {
        jest.dontMock('@nest-lab/throttler-storage-redis');
    }
});
