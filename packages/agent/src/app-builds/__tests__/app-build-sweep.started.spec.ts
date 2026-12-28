import { DataSource } from 'typeorm';
import { APP_BUILD_LOST_GRACE_MINUTES } from '@ever-works/contracts';
import { ENTITIES } from '../../database/_entities-inventory';
import { AppBuildRepository } from '../../database/repositories/app-build.repository';
import { WorkBuild } from '../../entities/work-build.entity';
import {
    APP_BUILD_LAST_QUESTIONS_BUDGET_MS,
    APP_BUILD_LAST_QUESTIONS_PER_TICK,
    AppBuildSweepService,
} from '../app-build-sweep.service';
import type { AppBuildWatchRunner } from '../app-build-watch.runner';
import type { AppBuildsService, AppBuildSpecSource } from '../app-builds.service';

/**
 * APW-05 T21 — the started half of §7.4's `lost` rule: a Build whose run started and
 * never came back is asked for one last time, then failed as `lost`.
 *
 * The Builds live in a real in-memory table read through the real repository, because
 * the deadline is only honest when the SQL that bounds it is the SQL production runs.
 */

const WORK_ID = '11111111-1111-4111-8111-111111111111';
const SHA = 'a'.repeat(40);
const NOW = Date.parse('2026-03-01T06:00:00.000Z');
const MINUTE = 60_000;

/** The Build's own limit in the App spec of these cases. */
const TIMEOUT_MINUTES = 60;
const DEADLINE = (TIMEOUT_MINUTES + APP_BUILD_LOST_GRACE_MINUTES) * MINUTE;

describe('AppBuildSweepService: Builds that started and never came back', () => {
    let dataSource: DataSource;
    let repository: AppBuildRepository;
    let nextNumber = 1;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        repository = new AppBuildRepository(dataSource.getRepository(WorkBuild));
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(WorkBuild).clear();
    });

    function seedStarted(overrides: Partial<WorkBuild> = {}): Promise<WorkBuild> {
        const rows = dataSource.getRepository(WorkBuild);
        const number = nextNumber++;
        return rows.save(
            rows.create({
                workId: WORK_ID,
                number,
                buildPluginId: 'github-actions-build',
                providerRunId: `run-${number}`,
                status: 'running',
                trigger: 'push',
                branch: 'main',
                commitSha: SHA,
                startedAt: new Date(NOW - DEADLINE - 1),
                lastObservedAt: new Date(NOW - DEADLINE),
                ...overrides,
            }),
        );
    }

    function stored(id: string): Promise<WorkBuild> {
        return dataSource.getRepository(WorkBuild).findOneOrFail({ where: { id } });
    }

    function harness(run: jest.Mock) {
        const service = {
            finalize: jest.fn(async () => ({ finalized: true })),
            dispatchWatch: jest.fn(async () => true),
        };
        const specs = {
            read: jest.fn(async () => ({
                spec: {
                    kind: 'app',
                    build: {
                        strategy: 'dockerfile',
                        resources: { timeoutMinutes: TIMEOUT_MINUTES },
                    },
                },
            })),
        };
        const sweeps = new AppBuildSweepService(
            repository,
            service as unknown as AppBuildsService,
            undefined,
            specs as unknown as AppBuildSpecSource,
            undefined,
            undefined,
            { run } as unknown as AppBuildWatchRunner,
        );
        return { sweeps, service };
    }

    const noAnswer = () => jest.fn().mockRejectedValue(new Error('502 Bad Gateway'));

    it('fails the Build as lost once its limit plus 30 minutes is over, after one last question', async () => {
        const build = await seedStarted();
        const run = noAnswer();
        const h = harness(run);

        const summary = await h.sweeps.sweep(NOW);

        expect(run.mock.calls).toEqual([[{ buildId: build.id, reason: 'sweep' }]]);
        const row = await stored(build.id);
        expect(row.status).toBe('failed');
        expect(row.failureClass).toBe('lost');
        expect(row.completedAt?.getTime()).toBe(NOW);
        expect(h.service.finalize.mock.calls).toEqual([[build.id]]);
        expect(summary).toMatchObject({ lostMarked: 1, lostFinalized: 1, lostAnswered: 0 });
    });

    it('neither asks about nor closes a Build that is still inside its limit', async () => {
        const build = await seedStarted({ startedAt: new Date(NOW - DEADLINE) });
        const run = noAnswer();
        const h = harness(run);

        await h.sweeps.sweep(NOW);

        expect(run).not.toHaveBeenCalled();
        expect((await stored(build.id)).status).toBe('running');
    });

    it('leaves a Build the build service answered about in the last 30 minutes', async () => {
        const build = await seedStarted({
            lastObservedAt: new Date(NOW - APP_BUILD_LOST_GRACE_MINUTES * MINUTE),
        });
        const run = noAnswer();
        const h = harness(run);

        await h.sweeps.sweep(NOW);

        expect(run).not.toHaveBeenCalled();
        expect((await stored(build.id)).status).toBe('running');
    });

    it('keeps the real result when the last question brings one', async () => {
        const build = await seedStarted();
        const run = jest.fn(async () => {
            await dataSource
                .getRepository(WorkBuild)
                .update(build.id, { status: 'succeeded', completedAt: new Date(NOW) });
            return { status: 'observed', reason: null, observedStatus: 'succeeded' };
        });
        const h = harness(run);

        const summary = await h.sweeps.sweep(NOW);

        const row = await stored(build.id);
        expect(row.status).toBe('succeeded');
        expect(row.failureClass).toBeNull();
        expect(h.service.finalize).not.toHaveBeenCalled();
        expect(summary).toMatchObject({ lostMarked: 0, lostAnswered: 1 });
    });

    it.each([
        ['the run is still going', { status: 'observed', reason: null, observedStatus: 'running' }],
        [
            'another observation holds the Build',
            { status: 'skipped', reason: 'leaseHeld', observedStatus: null },
        ],
    ])('leaves the Build open when %s', async (_case, answer) => {
        const build = await seedStarted();
        const h = harness(jest.fn().mockResolvedValue(answer));

        await h.sweeps.sweep(NOW);

        expect((await stored(build.id)).status).toBe('running');
        expect(h.service.finalize).not.toHaveBeenCalled();
    });

    it('asks a bounded number of last questions per tick, the oldest Builds first', async () => {
        const oldest = await seedStarted({ startedAt: new Date(NOW - 10 * DEADLINE) });
        for (let index = 0; index < APP_BUILD_LAST_QUESTIONS_PER_TICK; index += 1) {
            await seedStarted();
        }
        const run = noAnswer();
        const h = harness(run);

        await h.sweeps.sweep(NOW);

        expect(run).toHaveBeenCalledTimes(APP_BUILD_LAST_QUESTIONS_PER_TICK);
        expect(run.mock.calls[0]).toEqual([{ buildId: oldest.id, reason: 'sweep' }]);
    });

    it('stops asking for this tick when the build service hangs before it fails', async () => {
        const oldest = await seedStarted({ startedAt: new Date(NOW - 10 * DEADLINE) });
        const next = await seedStarted();
        let clock = NOW;
        const time = jest.spyOn(Date, 'now').mockImplementation(() => clock);
        const run = jest.fn(async () => {
            clock += APP_BUILD_LAST_QUESTIONS_BUDGET_MS;
            throw new Error('timed out');
        });
        const h = harness(run);

        await h.sweeps.sweep(NOW);
        time.mockRestore();

        expect(run).toHaveBeenCalledTimes(1);
        expect((await stored(oldest.id)).failureClass).toBe('lost');
        expect((await stored(next.id)).status).toBe('running');
    });
});
