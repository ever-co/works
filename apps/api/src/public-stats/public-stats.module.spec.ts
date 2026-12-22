// Public statistics — the module over HTTP: the real controller, service and
// off-switch middleware, behind the two global guards that matter here (the
// session guard's `@Public()` rule and the rate limiter), with the two
// repositories replaced by counters.
//
// The agent barrel is stubbed so the spec never drags the entity graph in. As
// in the real barrel, `DatabaseModule` does NOT provide the two repositories:
// the module provides them itself. `public-stats.wiring.spec.ts` boots the
// same module with the real repositories over a real database.
jest.mock('@ever-works/agent/database', () => {
    const { Module } = jest.requireActual('@nestjs/common');
    class AgentRunRepository {
        countRunningForPublicStats = jest.fn();
        countStartedForPublicStats = jest.fn();
    }
    class AgentRepository {
        countExistingForPublicStats = jest.fn();
    }
    class DatabaseModule {}
    Module({})(DatabaseModule);
    return { DatabaseModule, AgentRunRepository, AgentRepository };
});

import { readFileSync } from 'fs';
import { join } from 'path';
import {
    type CanActivate,
    type ExecutionContext,
    type INestApplication,
    Injectable,
    Logger,
    UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import * as request from 'supertest';
import { AgentRepository, AgentRunRepository } from '@ever-works/agent/database';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import type { PublicStatsConfig } from './public-stats.config';
import { PublicStatsModule, publicStatsModuleImports } from './public-stats.module';
import { PUBLIC_STATS_CONFIG } from './public-stats.tokens';

const ORG_A = '0b7e7c1e-6f6a-4c55-9a4c-1f2b3c4d5e6f';
const PATH = '/api/public/stats';

/** The session guard's rule, reduced to what this route depends on: `@Public()` or 401. */
@Injectable()
class SessionOrPublicGuard implements CanActivate {
    constructor(private readonly reflector: Reflector) {}

    canActivate(context: ExecutionContext): boolean {
        const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (isPublic) return true;
        throw new UnauthorizedException();
    }
}

interface Booted {
    app: INestApplication;
    runs: { countRunningForPublicStats: jest.Mock; countStartedForPublicStats: jest.Mock };
    agents: { countExistingForPublicStats: jest.Mock };
}

async function boot(config: Partial<PublicStatsConfig>, limitPerMinute = 1000): Promise<Booted> {
    const moduleRef = await Test.createTestingModule({
        imports: [
            ThrottlerModule.forRoot({
                throttlers: [{ name: 'long', ttl: 60_000, limit: limitPerMinute }],
            }),
            PublicStatsModule,
        ],
        providers: [
            { provide: APP_GUARD, useClass: SessionOrPublicGuard },
            { provide: APP_GUARD, useClass: ThrottlerGuard },
        ],
    })
        .overrideProvider(PUBLIC_STATS_CONFIG)
        .useValue({ enabled: true, ownOrganizationIds: [], warnings: [], ...config })
        .compile();
    const app = moduleRef.createNestApplication();
    // Listening once, on a free loopback port: every request of a test reuses this server.
    await app.listen(0, '127.0.0.1');

    const runs = moduleRef.get(AgentRunRepository, { strict: false }) as unknown as Booted['runs'];
    const agents = moduleRef.get(AgentRepository, {
        strict: false,
    }) as unknown as Booted['agents'];
    const own = (config.ownOrganizationIds ?? []).length > 0;
    runs.countRunningForPublicStats.mockResolvedValue({
        all: { runs: 7, agents: 5 },
        own: own ? { runs: 2, agents: 2 } : null,
    });
    runs.countStartedForPublicStats.mockResolvedValue({
        all: { started: 98_765, finished: 98_700 },
        own: own ? { started: 4_321, finished: 4_300 } : null,
    });
    agents.countExistingForPublicStats.mockResolvedValue({ all: 1_234, own: own ? 12 : null });
    return { app, runs, agents };
}

describe('public statistics — the module', () => {
    let booted: Booted | undefined;

    beforeEach(() => {
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        await booted?.app.close();
        booted = undefined;
        jest.restoreAllMocks();
    });

    describe('EVER_PUBLIC_STATS_ENABLED', () => {
        it.each([
            [undefined, false],
            ['', false],
            ['true', true],
            ['false', false],
            ['TRUE', false],
            ['1', false],
            ['yes', false],
        ])('EVER_PUBLIC_STATS_ENABLED=%s ⇒ module imported: %s', (value, imported) => {
            const env: Record<string, string | undefined> = {};
            if (value !== undefined) env.EVER_PUBLIC_STATS_ENABLED = value;
            expect(publicStatsModuleImports(env)).toEqual(imported ? [PublicStatsModule] : []);
        });

        it('is the ONLY way ApiModule reaches the module', () => {
            const source = readFileSync(join(__dirname, '..', 'api.module.ts'), 'utf8');
            expect(source.match(/\.\.\.publicStatsModuleImports\(\)/g)).toHaveLength(1);
            // Never imported unconditionally, by class, anywhere in the root module.
            expect(source).not.toMatch(/\bPublicStatsModule\b/);
        });
    });

    describe('switched on', () => {
        it('answers the counts to a caller with no session, cacheable for two seconds', async () => {
            booted = await boot({ ownOrganizationIds: [ORG_A] });

            const response = await request(booted.app.getHttpServer()).get(PATH).expect(200);

            expect(response.headers['cache-control']).toBe('public, max-age=2');
            expect(response.headers['content-type']).toMatch(/^application\/json/);
            expect(response.body).toEqual({
                computedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
                all: {
                    agents: 1_234,
                    agentsRunning: 5,
                    runsRunning: 7,
                    runsStarted: 98_765,
                    runsFinished: 98_700,
                },
                own: {
                    agents: 12,
                    agentsRunning: 2,
                    runsRunning: 2,
                    runsStarted: 4_321,
                    runsFinished: 4_300,
                },
            });
            expect(response.text).not.toContain(ORG_A);
            expect(booted.runs.countRunningForPublicStats).toHaveBeenCalledWith([ORG_A]);
        });

        it('has no `own` key when no Organization is configured', async () => {
            booted = await boot({});

            const response = await request(booted.app.getHttpServer()).get(PATH).expect(200);

            expect(Object.keys(response.body)).toEqual(['computedAt', 'all']);
        });

        it('reads the database once for a burst of requests', async () => {
            booted = await boot({});
            const server = booted.app.getHttpServer();

            await Promise.all(Array.from({ length: 25 }, () => request(server).get(PATH)));

            expect(booted.runs.countRunningForPublicStats).toHaveBeenCalledTimes(1);
            expect(booted.runs.countStartedForPublicStats).toHaveBeenCalledTimes(1);
            expect(booted.agents.countExistingForPublicStats).toHaveBeenCalledTimes(1);
        });

        it('is rate limited like every other route', async () => {
            booted = await boot({}, 3);
            const server = booted.app.getHttpServer();

            for (let index = 0; index < 3; index += 1) await request(server).get(PATH).expect(200);
            const refused = await request(server).get(PATH).expect(429);

            // A refused request is not told it may be cached.
            expect(refused.headers['cache-control']).not.toBe('public, max-age=2');
        });

        it('answers 503 with a plain message, and no cache header, when the counts cannot be read', async () => {
            booted = await boot({});
            booted.runs.countRunningForPublicStats.mockRejectedValue(
                new Error('connect ECONNREFUSED db.internal.example:5432'),
            );

            const response = await request(booted.app.getHttpServer()).get(PATH).expect(503);

            expect(response.body).toEqual({
                statusCode: 503,
                error: 'Service Unavailable',
                message: 'Statistics are temporarily unavailable',
            });
            expect(response.text).not.toContain('ECONNREFUSED');
            expect(response.text).not.toContain('db.internal.example');
            expect(response.headers['cache-control']).not.toBe('public, max-age=2');
        });

        it('serves nothing else under the path', async () => {
            booted = await boot({});
            const server = booted.app.getHttpServer();

            await request(server).post(PATH).expect(404);
            await request(server).get(`${PATH}/organizations`).expect(404);
        });
    });

    describe('in the graph although switched off', () => {
        it('answers the 404 of an absent route and reads nothing', async () => {
            booted = await boot({ enabled: false, ownOrganizationIds: [ORG_A] });

            const response = await request(booted.app.getHttpServer()).get(PATH).expect(404);

            expect(response.body).toEqual({
                statusCode: 404,
                error: 'Not Found',
                message: 'Cannot GET /api/public/stats',
            });
            expect(response.headers['cache-control']).not.toBe('public, max-age=2');
            expect(booted.runs.countRunningForPublicStats).not.toHaveBeenCalled();
            expect(booted.runs.countStartedForPublicStats).not.toHaveBeenCalled();
            expect(booted.agents.countExistingForPublicStats).not.toHaveBeenCalled();
        });

        it('answers that 404 before the rate limiter counts the request', async () => {
            booted = await boot({ enabled: false }, 2);
            const server = booted.app.getHttpServer();

            for (let index = 0; index < 5; index += 1) await request(server).get(PATH).expect(404);
        });
    });
});
