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
import { AuthController } from './auth.controller';

/**
 * Guest starts as production counts them: several API pods with one shared counter, called by the
 * web server, which passes the visitor's address on in `X-Forwarded-For`. Real HTTP, Express, guard,
 * throttler, controller and captcha verifier; the provider and the account creation are stand-ins.
 */
describe('POST /api/auth/anonymous over HTTP', () => {
    const SETTINGS = ['CAPTCHA_PROVIDER', 'CAPTCHA_SECRET'] as const;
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
});
