jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('@ever-works/agent/entities', () => ({
    ActivityActionType: { USER_LOGIN: 'USER_LOGIN' },
    ActivityStatus: { COMPLETED: 'COMPLETED' },
}));
jest.mock('@ever-works/agent/activity-log', () => ({
    ActivityLogService: class ActivityLogService {},
}));
jest.mock('@ever-works/agent/services', () => ({
    ZeroFrictionFunnelService: class ZeroFrictionFunnelService {},
}));

import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerModule, ThrottlerStorageService } from '@nestjs/throttler';
import * as request from 'supertest';
import { ActivityLogService } from '@ever-works/agent/activity-log';
import { resolveTrustProxyHops } from '../../config/trust-proxy';
import { throttlerConfig } from '../../config/throttler.config';
import { UserAwareThrottlerGuard } from '../../config/user-aware-throttler.guard';
import { AnonymousAuthService } from '../services/anonymous-auth.service';
import { AuthService } from '../services/auth.service';
import { CAPTCHA_FETCH, CaptchaVerifierService } from '../services/captcha-verifier.service';
import { GuestStartLimitService } from '../services/guest-start-limit.service';
import { AuthController } from './auth.controller';

/**
 * Guest starts as production counts them: several API pods with one shared counter, called by the
 * web server, which passes the visitor's address on in `X-Forwarded-For`. Real HTTP, Express, guard,
 * throttler, controller and captcha verifier; the provider and the account creation are stand-ins.
 */
describe('POST /api/auth/anonymous over HTTP', () => {
    const SETTINGS = [
        'CAPTCHA_PROVIDER',
        'CAPTCHA_SECRET',
        'ANONYMOUS_STARTS_PER_HOUR',
        'ANONYMOUS_START_TRIES_PER_HOUR',
        'E2E_DISABLE_AUTH_THROTTLE',
        'NODE_ENV',
    ] as const;
    const saved: Record<string, string | undefined> = {};
    let counter: ThrottlerStorageService;
    let pods: NestExpressApplication[];
    let countedAddresses: (string | null)[];
    let warnings: jest.SpyInstance;

    const provider = async (_url: string, init: RequestInit) => {
        const token = new URLSearchParams(String(init.body)).get('response');
        const answer =
            token === 'good'
                ? { success: true }
                : { success: false, 'error-codes': ['timeout-or-duplicate'] };
        return new Response(JSON.stringify(answer));
    };

    async function startPod(): Promise<NestExpressApplication> {
        const createAnonymousUser = async ({ ipAddress }: { ipAddress: string | null }) => {
            countedAddresses.push(ipAddress);
            return { access_token: 'token', user: { id: 'guest' } };
        };
        const moduleRef = await Test.createTestingModule({
            imports: [ThrottlerModule.forRoot({ ...throttlerConfig, storage: counter })],
            controllers: [AuthController],
            providers: [
                { provide: APP_GUARD, useClass: UserAwareThrottlerGuard },
                CaptchaVerifierService,
                GuestStartLimitService,
                { provide: CAPTCHA_FETCH, useValue: provider },
                { provide: AnonymousAuthService, useValue: { createAnonymousUser } },
                { provide: AuthService, useValue: { rememberLocale: async () => undefined } },
                { provide: ActivityLogService, useValue: { log: async () => undefined } },
            ],
        })
            .useMocker(() => ({}))
            .compile();
        const app = moduleRef.createNestApplication<NestExpressApplication>();
        app.set('trust proxy', resolveTrustProxyHops({}));
        await app.listen(0, '127.0.0.1');
        return app;
    }

    function start(pod: number, visitor: string, captchaToken = 'good') {
        return request(pods[pod].getHttpServer())
            .post('/api/auth/anonymous')
            .set('X-Forwarded-For', visitor)
            .send({ captchaToken });
    }

    beforeEach(async () => {
        for (const name of SETTINGS) saved[name] = process.env[name];
        delete process.env.ANONYMOUS_STARTS_PER_HOUR;
        delete process.env.ANONYMOUS_START_TRIES_PER_HOUR;
        delete process.env.E2E_DISABLE_AUTH_THROTTLE;
        process.env.CAPTCHA_PROVIDER = 'turnstile';
        process.env.CAPTCHA_SECRET = 'test-secret';
        warnings = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        countedAddresses = [];
        counter = new ThrottlerStorageService();
        pods = [await startPod(), await startPod()];
    });

    afterEach(async () => {
        await Promise.all(pods.map((pod) => pod.close()));
        counter.onApplicationShutdown();
        warnings.mockRestore();
        for (const name of SETTINGS) {
            if (saved[name] === undefined) delete process.env[name];
            else process.env[name] = saved[name];
        }
    });

    it('counts each visitor on their own, although all come through one web server', async () => {
        const visitors = [1, 2, 3, 4, 5, 6, 7].map((host) => `198.51.100.${host}`);
        for (const [index, visitor] of visitors.entries()) {
            await start(index % 2, visitor).expect(201);
        }
        expect(countedAddresses).toEqual(visitors);
    });

    it('refuses the sixth start of one visitor on every pod, and says how long to wait', async () => {
        for (let index = 0; index < 5; index++) await start(index % 2, '198.51.100.7').expect(201);

        const refused = await start(1, '198.51.100.7').expect(429);

        expect(refused.body).toEqual({
            statusCode: 429,
            message: 'ThrottlerException: Too Many Requests',
            code: 'too_many_starts',
            retryAfterSeconds: expect.any(Number),
        });
        expect(refused.body.retryAfterSeconds).toBeGreaterThan(3500);
        expect(refused.body.retryAfterSeconds).toBeLessThanOrEqual(3600);
        expect(refused.headers['retry-after']).toBe(String(refused.body.retryAfterSeconds));
        const logged = warnings.mock.calls.map(([line]) => String(line)).join('\n');
        expect(logged).toContain('code=too_many_starts');
        expect(logged).toContain('198.51.100.0/24');
        expect(logged).not.toContain('198.51.100.7');
        await start(1, '198.51.100.8').expect(201);
    });

    it('leaves a visitor all five starts after captchas that expired', async () => {
        const visitor = '198.51.100.7';
        for (let index = 0; index < 5; index++) {
            const refused = await start(index % 2, visitor, 'old').expect(400);
            expect(refused.body.code).toBe('captcha_expired');
        }

        for (let index = 0; index < 5; index++) await start(index % 2, visitor).expect(201);

        await start(0, visitor).expect(429);
        expect(countedAddresses).toHaveLength(5);
    });

    it('stops a visitor whose captcha keeps failing after twenty tries', async () => {
        const visitor = '198.51.100.7';
        for (let index = 0; index < 20; index++) await start(index % 2, visitor, 'old').expect(400);

        const refused = await start(0, visitor, 'old').expect(429);

        expect(refused.body.code).toBe('too_many_starts');
        expect(countedAddresses).toHaveLength(0);
    });

    it('hands out no more than five guests when many tries arrive at once on all pods', async () => {
        const answers = await Promise.all(
            Array.from({ length: 16 }, (_, index) => start(index % 2, '198.51.100.7')),
        );

        const statuses = answers.map((answer) => answer.status);
        expect(statuses.filter((status) => status === 201)).toHaveLength(5);
        expect(statuses.filter((status) => status === 429)).toHaveLength(11);
        expect(countedAddresses).toHaveLength(5);
    });

    it('counts one IPv6 line as one visitor, whatever address it takes next', async () => {
        for (let index = 0; index < 5; index++) {
            await start(index % 2, `2001:db8:7:1::${index + 1}`).expect(201);
        }

        await start(0, '2001:db8:7:1:a:b:c:d').expect(429);
        await start(0, '2001:db8:7:2::1').expect(201);
    });

    it('counts an IPv4 visitor once, also when the address is written as IPv6', async () => {
        for (let index = 0; index < 5; index++) await start(index % 2, '198.51.100.7').expect(201);

        await start(0, '::ffff:198.51.100.7').expect(429);
        await start(0, '::ffff:198.51.100.8').expect(201);
    });

    it("takes the operator's numbers", async () => {
        process.env.ANONYMOUS_STARTS_PER_HOUR = '2';
        process.env.ANONYMOUS_START_TRIES_PER_HOUR = '3';
        const visitor = '198.51.100.7';

        await start(0, visitor).expect(201);
        await start(1, visitor).expect(201);
        await start(0, visitor).expect(429);
        expect(countedAddresses).toHaveLength(2);
    });

    it('starts no guest while the shared counter does not answer', async () => {
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const increment = counter.increment.bind(counter);
        jest.spyOn(counter, 'increment').mockImplementation(async (key, ttl, limit, ...rest) => {
            if (limit === 5) throw new Error('connection lost');
            return increment(key, ttl, limit, ...rest);
        });

        await start(0, '198.51.100.7').expect(500);

        expect(countedAddresses).toHaveLength(0);
        jest.restoreAllMocks();
    });

    it('lets the e2e switch lift the limit in tests, never in production', async () => {
        process.env.E2E_DISABLE_AUTH_THROTTLE = 'true';
        const visitor = '198.51.100.7';
        for (let index = 0; index < 7; index++) await start(0, visitor).expect(201);

        process.env.NODE_ENV = 'production';
        for (let index = 0; index < 5; index++) await start(0, visitor).expect(201);
        await start(0, visitor).expect(429);
    });
});
