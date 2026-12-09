import 'reflect-metadata';
import { type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule, getDataSourceToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import type { DataSource } from 'typeorm';
import {
    AgentRepository,
    AgentRunRepository,
    DatabaseModule,
    ENTITIES,
} from '@ever-works/agent/database';
import { Agent, AgentRun, AgentScope, AgentStatus } from '@ever-works/agent/entities';
import type { PublicStatsConfig } from './public-stats.config';
import { PublicStatsModule } from './public-stats.module';
import { PUBLIC_STATS_CONFIG } from './public-stats.tokens';

/**
 * Public statistics — the module as Nest wires it in the API: the REAL
 * `PublicStatsModule` with the REAL `AgentRepository` / `AgentRunRepository`,
 * over a real (in-memory better-sqlite3) database, answered over HTTP.
 *
 * `public-stats.module.spec.ts` replaces the repositories with counters, so
 * it cannot see a module that fails to resolve them. This one can: its
 * stand-in for `DatabaseModule` exports what the real one exports for these
 * two tables — the TypeORM repositories, and NEITHER `AgentRepository` nor
 * `AgentRunRepository` (the agent-side `AgentsModule` owns those). The module
 * boots here only if it provides them itself.
 */
@Module({
    imports: [
        TypeOrmModule.forRoot({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        }),
        TypeOrmModule.forFeature(ENTITIES),
    ],
    exports: [TypeOrmModule],
})
class TestDatabaseModule {}

const USER = '11111111-1111-4111-8111-111111111111';
const OURS_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const OURS_B = 'aaaaaaaa-0000-4000-8000-000000000002';
const CUSTOMER = 'cccccccc-0000-4000-8000-000000000001';
const PATH = '/api/public/stats';

interface Booted {
    app: INestApplication;
    dataSource: DataSource;
}

async function boot(config: Partial<PublicStatsConfig>): Promise<Booted> {
    const moduleRef = await Test.createTestingModule({ imports: [PublicStatsModule] })
        .overrideModule(DatabaseModule)
        .useModule(TestDatabaseModule)
        .overrideProvider(PUBLIC_STATS_CONFIG)
        .useValue({ enabled: true, ownOrganizationIds: [], warnings: [], ...config })
        .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.init();

    // The repositories the service got are the real ones, from this module.
    expect(moduleRef.get(AgentRunRepository, { strict: false })).toBeInstanceOf(AgentRunRepository);
    expect(moduleRef.get(AgentRepository, { strict: false })).toBeInstanceOf(AgentRepository);

    const dataSource = app.get<DataSource>(getDataSourceToken());
    // The rows below name a user and Organizations that have no row of their own.
    await dataSource.query('PRAGMA foreign_keys = OFF');
    return { app, dataSource };
}

describe('public statistics — the module wired to a real database', () => {
    let booted: Booted | undefined;
    let agentSeq = 0;

    afterEach(async () => {
        await booted?.app.close();
        booted = undefined;
    });

    async function seedAgent(
        dataSource: DataSource,
        organizationId: string | null,
        status: AgentStatus = AgentStatus.ACTIVE,
    ): Promise<Agent> {
        agentSeq += 1;
        const repository = dataSource.getRepository(Agent);
        return repository.save(
            repository.create({
                userId: USER,
                organizationId,
                scope: AgentScope.TENANT,
                name: `Secret Agent ${agentSeq}`,
                slug: `secret-agent-${agentSeq}`,
                status,
                permissions: {},
            } as Partial<Agent>),
        );
    }

    function seedRun(
        dataSource: DataSource,
        agent: Agent,
        status: AgentRun['status'],
        started: boolean,
    ): Promise<AgentRun> {
        const repository = dataSource.getRepository(AgentRun);
        return repository.save(
            repository.create({
                userId: USER,
                agentId: agent.id,
                organizationId: agent.organizationId,
                triggerKind: 'task',
                status,
                gateAttempts: 0,
                persistent: false,
                awaitingInput: false,
                interruptRequested: false,
                startedAt: started ? new Date('2026-12-08T09:00:00.000Z') : null,
            } as Partial<AgentRun>),
        );
    }

    it('boots, and answers zeros for an installation with no Agent and no run', async () => {
        booted = await boot({});

        const response = await request(booted.app.getHttpServer()).get(PATH).expect(200);

        expect(response.body).toEqual({
            computedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
            all: { agents: 0, agentsRunning: 0, runsRunning: 0, runsStarted: 0, runsFinished: 0 },
        });
    });

    it('answers the real counts, for the whole installation and for our own Organizations', async () => {
        booted = await boot({ ownOrganizationIds: [OURS_A, OURS_B] });
        const { dataSource } = booted;

        // Two of our Organizations, one customer and one personal account.
        const oursA = await seedAgent(dataSource, OURS_A);
        const oursB = await seedAgent(dataSource, OURS_B, AgentStatus.PAUSED);
        const customer = await seedAgent(dataSource, CUSTOMER);
        const personal = await seedAgent(dataSource, null, AgentStatus.DRAFT);
        await seedAgent(dataSource, OURS_A, AgentStatus.ARCHIVED);

        // Five running (two on the same Agent) …
        await seedRun(dataSource, oursA, 'running', true);
        await seedRun(dataSource, oursA, 'running', true);
        await seedRun(dataSource, oursB, 'running', true);
        await seedRun(dataSource, customer, 'running', true);
        await seedRun(dataSource, personal, 'running', true);
        // … one put back in the queue after it had started …
        await seedRun(dataSource, oursA, 'queued', true);
        // … three finished …
        await seedRun(dataSource, oursA, 'completed', true);
        await seedRun(dataSource, customer, 'failed', true);
        await seedRun(dataSource, personal, 'cancelled', true);
        // … and three that never started.
        await seedRun(dataSource, customer, 'queued', false);
        await seedRun(dataSource, customer, 'cancelled', false);
        await seedRun(dataSource, oursB, 'failed', false);

        const response = await request(booted.app.getHttpServer()).get(PATH).expect(200);

        expect(response.headers['cache-control']).toBe('public, max-age=2');
        expect(response.body).toEqual({
            computedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
            all: { agents: 4, agentsRunning: 4, runsRunning: 5, runsStarted: 9, runsFinished: 3 },
            own: { agents: 2, agentsRunning: 2, runsRunning: 3, runsStarted: 5, runsFinished: 1 },
        });

        // Counts only: nothing that identifies an Organization, a person or an Agent.
        for (const secret of [OURS_A, OURS_B, CUSTOMER, USER, oursA.id, customer.id, 'Secret']) {
            expect(response.text).not.toContain(secret);
        }
    });
});
