import 'reflect-metadata';
import { EventEmitter } from 'node:events';
import { inspect } from 'node:util';
import { Logger, RequestMethod, ServiceUnavailableException } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { ThrottlerException, type ThrottlerStorage } from '@nestjs/throttler';
import { WorkSiController, WorkSiVisitorController } from '../works/work-si.controller';
import { buildThrottlerConfig, CONFIGURED_THROTTLE } from './throttler.config';
import { UserAwareThrottlerGuard } from './user-aware-throttler.guard';

// Only the storage constructor and the dependencies behind the route handlers are replaced.
// Nest still evaluates the real route metadata, generates tracker keys and enforces each tier.
const mockStorage = jest.fn();
jest.mock('@nest-lab/throttler-storage-redis', () => ({
    ThrottlerStorageRedisService: mockStorage,
}));
jest.mock('@ever-works/agent/services', () => ({ WorkSiService: jest.fn() }));
jest.mock('../auth', () => ({
    ...jest.requireActual('../auth/decorators/user.decorator'),
    ...jest.requireActual('../auth/decorators/public.decorator'),
    AuthService: jest.fn(),
    AuthSessionGuard: jest.fn(),
}));

const unavailable = 'synthetic-private-storage-error';
const endpoint = 'redis://127.0.0.1:0';

function request(visitor: boolean, action: string, ip = '192.0.2.1') {
    const controller = visitor ? WorkSiVisitorController : WorkSiController;
    const handler = Object.getOwnPropertyDescriptor(controller.prototype, action)?.value;
    if (typeof handler !== 'function') throw new Error('Missing fixture action');
    return new ExecutionContextHost(
        [
            { ip, headers: {}, method: 'POST' },
            { header: jest.fn(), setHeader: jest.fn() },
        ],
        controller,
        handler,
    );
}

function counter(): ThrottlerStorage & { redis: EventEmitter } {
    const hits = new Map<string, number>();
    return {
        redis: new EventEmitter(),
        increment: jest.fn((key: string, ttl: number, limit: number) => {
            const totalHits = (hits.get(key) ?? 0) + 1;
            hits.set(key, totalHits);
            return Promise.resolve({
                totalHits,
                timeToExpire: Math.ceil(ttl / 1000),
                isBlocked: totalHits > limit,
                timeToBlockExpire: 60,
            });
        }),
    };
}

async function guard(local: ThrottlerStorage) {
    const options = await buildThrottlerConfig();
    const storage = options.storage ?? local;
    return new UserAwareThrottlerGuard(options, storage, new Reflector());
}

describe('configured distributed Work SI limits', () => {
    beforeEach(() => {
        jest.replaceProperty(process, 'env', { NODE_ENV: 'test', THROTTLER_REDIS_URL: endpoint });
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
        mockStorage.mockReset();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('does not disclose initialization details or substitute local limits for hosted requests', async () => {
        mockStorage.mockImplementation(() => {
            throw new Error(unavailable);
        });
        const local = counter();
        const api = await guard(local);
        expect(mockStorage).toHaveBeenCalledWith(endpoint);
        const messages = [
            ...jest.mocked(console.warn).mock.calls,
            ...jest.mocked(Logger.warn).mock.calls,
        ];
        expect(messages).toHaveLength(1);
        expect(inspect(messages)).not.toContain(unavailable);
        expect(inspect(messages)).not.toContain(endpoint);
        for (const action of ['manifest', 'ask', 'material', 'evidence']) {
            await expect(api.canActivate(request(true, action))).rejects.toBeInstanceOf(
                ServiceUnavailableException,
            );
        }
        for (const action of [
            'ask',
            'submitFeedback',
            'draft',
            'memberQuestion',
            'consult',
            'activate',
        ]) {
            await expect(api.canActivate(request(false, action))).rejects.toBeInstanceOf(
                ServiceUnavailableException,
            );
        }
        expect(local.increment).not.toHaveBeenCalled();
        await expect(api.canActivate(request(false, 'revoke'))).resolves.toBe(true);
        await expect(api.canActivate(request(false, 'status'))).resolves.toBe(true);
        expect(local.increment).toHaveBeenCalled();
    });

    it('does not silently accept a storage implementation without driver events', async () => {
        mockStorage.mockReturnValue({ increment: jest.fn() });
        const local = counter();
        const api = await guard(local);
        await expect(api.canActivate(request(true, 'ask'))).rejects.toBeInstanceOf(
            ServiceUnavailableException,
        );
        expect(Logger.warn).toHaveBeenCalledTimes(1);
        expect(local.increment).not.toHaveBeenCalled();
    });

    it('logs one safe connection warning per outage without forwarding driver stacks', async () => {
        const shared = counter();
        mockStorage.mockReturnValue(shared);
        await guard(counter());
        shared.redis.emit('error', new Error(unavailable));
        shared.redis.emit('error', new Error(unavailable));
        expect(Logger.warn).toHaveBeenCalledTimes(1);
        shared.redis.emit('ready');
        shared.redis.emit('error', new Error(unavailable));
        expect(Logger.warn).toHaveBeenCalledTimes(2);
        expect(inspect(jest.mocked(Logger.warn).mock.calls)).not.toContain(unavailable);
    });

    it('refuses a substituted per-process counter even if the configured service initialized', async () => {
        mockStorage.mockReturnValue(counter());
        const local = counter();
        const api = new UserAwareThrottlerGuard(
            await buildThrottlerConfig(),
            local,
            new Reflector(),
        );
        await expect(api.canActivate(request(true, 'ask'))).rejects.toBeInstanceOf(
            ServiceUnavailableException,
        );
        expect(local.increment).not.toHaveBeenCalled();
    });

    it('returns a generic failure on a storage error without retrying on the local counter', async () => {
        const shared = counter();
        jest.mocked(shared.increment).mockRejectedValueOnce(new Error(unavailable));
        mockStorage.mockReturnValue(shared);
        const local = counter();
        const api = await guard(local);
        const result = await api.canActivate(request(true, 'ask')).catch((error: unknown) => error);
        expect(result).toBeInstanceOf(ServiceUnavailableException);
        expect(inspect(result)).not.toContain(unavailable);
        expect(local.increment).not.toHaveBeenCalled();
        expect(shared.increment).toHaveBeenCalledTimes(1);
        await expect(api.canActivate(request(true, 'ask'))).resolves.toBe(true);
    });

    it('applies one 12-request visitor bucket across two guards and retains 429 and caller isolation', async () => {
        const shared = counter();
        mockStorage.mockImplementation(() => ({
            increment: shared.increment,
            redis: new EventEmitter(),
        }));
        const first = await guard(counter());
        const second = await guard(counter());
        for (let n = 0; n < 6; n++) {
            await expect(first.canActivate(request(true, 'ask'))).resolves.toBe(true);
            await expect(second.canActivate(request(true, 'ask'))).resolves.toBe(true);
        }
        await expect(first.canActivate(request(true, 'ask'))).rejects.toBeInstanceOf(
            ThrottlerException,
        );
        await expect(second.canActivate(request(true, 'ask', '192.0.2.2'))).resolves.toBe(true);
        await expect(second.canActivate(request(true, 'manifest'))).resolves.toBe(true);
    });

    it('keeps intentional single-process deployments local when no shared backend was configured', async () => {
        delete process.env.THROTTLER_REDIS_URL;
        const local = counter();
        const api = await guard(local);
        await expect(api.canActivate(request(true, 'ask'))).resolves.toBe(true);
        expect(local.increment).toHaveBeenCalled();
        expect(mockStorage).not.toHaveBeenCalled();
    });
});

it('protects every public, metered and hosted operation while keeping local controls available', () => {
    const reflector = new Reflector();
    function routes(controller: typeof WorkSiController | typeof WorkSiVisitorController) {
        const paths: Record<string, boolean> = {};
        for (const name of Object.getOwnPropertyNames(controller.prototype)) {
            const handler = Object.getOwnPropertyDescriptor(controller.prototype, name)?.value;
            if (typeof handler !== 'function') continue;
            const verb = reflector.get<RequestMethod>(METHOD_METADATA, handler);
            if (verb === undefined) continue;
            const path = reflector.get<string>(PATH_METADATA, handler);
            paths[RequestMethod[verb] + ' ' + path] =
                reflector.getAllAndOverride<boolean>(CONFIGURED_THROTTLE, [handler, controller]) ===
                true;
        }
        return paths;
    }
    expect(routes(WorkSiVisitorController)).toEqual({
        'GET manifest': true,
        'POST training-material': true,
        'POST public-evidence': true,
        'POST ask': true,
    });
    expect(routes(WorkSiController)).toEqual({
        'GET /': false,
        'GET training': false,
        'PUT training': false,
        'POST feedback': true,
        'GET feedback': false,
        'PUT feedback': false,
        'GET preview': false,
        'PUT release': true,
        'GET consultation': false,
        'POST consultation': true,
        'POST global-ask': true,
        'POST draft': true,
        'POST draft/review': false,
        'POST revoke': false,
        'POST ask': true,
    });
});
