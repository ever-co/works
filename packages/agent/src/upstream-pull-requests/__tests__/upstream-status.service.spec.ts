import type { GitPullRequestCheck, GitPullRequestStatus } from '@ever-works/plugin';
import { DataSource, Repository } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { UpstreamPullRequestRepository } from '../../database/repositories/upstream-pull-request.repository';
import { UpstreamPullRequest } from '../../entities/upstream-pull-request.entity';
import { UpstreamPullRequestRecordService } from '../upstream-pull-request-record.service';
import {
    summarizeUpstreamChecks,
    UPSTREAM_UNREACHABLE_DETAIL,
    UpstreamStatusService,
} from '../upstream-status.service';

/**
 * APW-09 T18, first half — a pull request that was merged or closed on the original project ends
 * its record, so it no longer counts as open. Runs against a real better-sqlite3 schema.
 */

const NOW = new Date('2026-12-20T12:00:00.000Z');
const MINUTE = 60_000;
const DAY = 86_400_000;

const minutesFromNow = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

function status(overrides: Partial<GitPullRequestStatus> = {}): GitPullRequestStatus {
    return {
        number: 7,
        state: 'open',
        merged: false,
        headSha: 'a'.repeat(40),
        ciState: 'passing',
        checks: [],
        checksComplete: true,
        ...overrides,
    };
}

function check(conclusion: GitPullRequestCheck['conclusion']): GitPullRequestCheck {
    return { name: 'build', status: 'completed', conclusion };
}

describe('UpstreamStatusService', () => {
    let dataSource: DataSource;
    let rows: Repository<UpstreamPullRequest>;
    let records: UpstreamPullRequestRepository;
    let getPullRequestStatus: jest.Mock;
    let resolveForBackgroundJob: jest.Mock;
    let runExclusive: jest.Mock;
    let log: jest.Mock;
    let service: UpstreamStatusService;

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
        rows = dataSource.getRepository(UpstreamPullRequest);
        records = new UpstreamPullRequestRepository(rows);
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await rows.clear();
        getPullRequestStatus = jest.fn(async () => status());
        resolveForBackgroundJob = jest.fn(async () => ({
            usable: true,
            credential: { token: 'member-token', providerId: 'github', userId: 'owner' },
        }));
        runExclusive = jest.fn(async (_key: string, run: () => Promise<unknown>) => ({
            acquired: true,
            result: await run(),
        }));
        log = jest.fn(async () => undefined);
        service = new UpstreamStatusService(
            records,
            new UpstreamPullRequestRecordService(records, { log } as never),
            { resolveForBackgroundJob } as never,
            { getPullRequestStatus } as never,
            { runExclusive } as never,
        );
    });

    let seq = 0;
    async function openRecord(overrides: Partial<UpstreamPullRequest> = {}): Promise<string> {
        seq += 1;
        const saved = await rows.save(
            rows.create({
                userId: 'sam',
                workId: 'w1',
                sourceTaskId: `t${seq}`,
                upstreamOwner: 'acme',
                upstreamRepo: 'bookings',
                baseBranch: 'main',
                headOwner: 'sam',
                headRepo: 'bookings',
                headBranch: `fix-${seq}`,
                state: 'open',
                number: seq,
                openedAt: daysAgo(1),
                lastUpstreamActivityAt: daysAgo(1),
                nextCheckAt: minutesFromNow(-1),
                ...overrides,
            }),
        );
        return saved.id;
    }

    const read = (id: string) => rows.findOneByOrFail({ id });
    const sweep = () => service.runSweep(NOW.getTime());

    it('ends a merged pull request, so it no longer counts against the limit of open ones', async () => {
        const id = await openRecord();
        getPullRequestStatus.mockResolvedValue(status({ state: 'merged', merged: true }));

        const summary = await sweep();

        expect(summary).toMatchObject({ skipped: null, scanned: 1, merged: 1 });
        const row = await read(id);
        expect(row.state).toBe('merged');
        expect(row.mergedAt).toEqual(NOW);
        expect(row.nextCheckAt).toBeNull();
        expect(await records.countOpenByUserOnUpstream('sam', 'acme', 'bookings')).toBe(0);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][0]).toMatchObject({
            userId: 'sam',
            action: 'app.upstream_pr.merged',
        });
        expect(getPullRequestStatus).toHaveBeenCalledWith(
            'acme',
            'bookings',
            row.number,
            expect.objectContaining({ token: 'member-token', providerId: 'github' }),
        );
    });

    it('ends a closed pull request, and one the provider no longer knows', async () => {
        const closed = await openRecord({ number: 1 });
        const gone = await openRecord({ number: 2 });
        getPullRequestStatus.mockImplementation(async (_owner, _repo, number) =>
            number === 1 ? status({ state: 'closed' }) : null,
        );

        await sweep();

        expect(await read(closed)).toMatchObject({ state: 'closed', refusalDetail: null });
        expect(await read(gone)).toMatchObject({
            state: 'closed',
            refusalDetail: UPSTREAM_UNREACHABLE_DETAIL,
        });
    });

    it('looks again after 30 minutes, later after 6 hours, and stops after 90 quiet days', async () => {
        const fresh = await openRecord();
        const older = await openRecord({ lastUpstreamActivityAt: daysAgo(8) });
        const silent = await openRecord({ lastUpstreamActivityAt: daysAgo(91) });

        await sweep();

        expect((await read(fresh)).nextCheckAt).toEqual(minutesFromNow(30));
        expect((await read(older)).nextCheckAt).toEqual(minutesFromNow(6 * 60));
        expect((await read(silent)).nextCheckAt).toBeNull();
        expect((await read(fresh)).checksSummary).toBe('passing');
        expect(log).not.toHaveBeenCalled();
    });

    it('counts a new commit as activity and starts the first week again', async () => {
        const id = await openRecord({
            lastUpstreamActivityAt: daysAgo(30),
            lastCheckedAt: daysAgo(1),
            headSha: 'b'.repeat(40),
            checksSummary: 'passing',
        });

        await sweep();

        const row = await read(id);
        expect(row.lastUpstreamActivityAt).toEqual(NOW);
        expect(row.nextCheckAt).toEqual(minutesFromNow(30));
    });

    it('keeps the state when the provider fails or the connection is paused', async () => {
        const failing = await openRecord({ workId: 'w1' });
        const paused = await openRecord({ workId: 'w2', lastUpstreamActivityAt: daysAgo(91) });
        getPullRequestStatus.mockRejectedValue(new Error('provider is down'));
        resolveForBackgroundJob.mockImplementation(async (workId: string) =>
            workId === 'w2'
                ? { usable: false, workId, reason: 'disconnected' }
                : {
                      usable: true,
                      credential: { token: 'member-token', providerId: 'github', userId: 'owner' },
                  },
        );

        const summary = await sweep();

        expect(summary).toMatchObject({ failed: 1, waitingForCredential: 1 });
        expect(await read(failing)).toMatchObject({
            state: 'open',
            nextCheckAt: minutesFromNow(30),
        });
        // No answer never ends the tracking, however long it was quiet.
        expect(await read(paused)).toMatchObject({
            state: 'open',
            nextCheckAt: minutesFromNow(6 * 60),
        });
        expect(getPullRequestStatus).toHaveBeenCalledTimes(1);
    });

    it('reads only what is due, and nothing while another process holds the lock', async () => {
        await openRecord({ nextCheckAt: minutesFromNow(5) });
        await openRecord({ nextCheckAt: null });
        await openRecord({ state: 'merged' });
        expect(await sweep()).toMatchObject({ skipped: null, scanned: 0 });

        await openRecord();
        runExclusive.mockResolvedValue({ acquired: false });
        expect(await sweep()).toMatchObject({ skipped: 'locked', scanned: 0 });
        expect(getPullRequestStatus).not.toHaveBeenCalled();
    });

    it('never calls a run that waits for a maintainer failing', () => {
        const waiting = status({ ciState: 'failing', checks: [check('action_required')] });
        const broken = status({
            ciState: 'failing',
            checks: [check('action_required'), check('failure')],
        });
        const partly = status({ checks: [check('success')], checksComplete: false });

        expect(summarizeUpstreamChecks(waiting)).toBe('waiting_for_maintainers');
        expect(summarizeUpstreamChecks(broken)).toBe('failing');
        expect(summarizeUpstreamChecks(partly)).toBe('pending');
        expect(summarizeUpstreamChecks(status({ ciState: 'unknown' }))).toBe('unknown');
    });
});
