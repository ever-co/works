import { DataSource } from 'typeorm';
import { FEED_AWAY_BUDGET_MS, FEED_AWAY_SCAN_MAX } from '@ever-works/contracts';
import { ENTITIES } from '@src/database/_entities-inventory';
import { ActivityLogRepository } from '@src/database/repositories/activity-log.repository';
import { AgentRepository } from '@src/database/repositories/agent.repository';
import { FeedReadStateRepository } from '@src/database/repositories/feed-read-state.repository';
import { ActivityLog } from '@src/entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '@src/entities/activity-log.types';
import { Agent } from '@src/entities/agent.entity';
import { FeedReadState } from '@src/entities/feed-read-state.entity';
import { FeedAwaySummaryService } from './feed-away-summary.service';
import { FeedReadStateService } from './feed-read-state.service';
import { FeedInvalidCursorError, FeedService } from './feed.service';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '22222222-2222-4222-8222-222222222222';
const TENANT = '33333333-3333-4333-8333-333333333333';
const ORG = '44444444-4444-4444-8444-444444444444';
const AGENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PERSONAL = { tenantId: TENANT, organizationId: null };
const COMPANY = { tenantId: TENANT, organizationId: ORG };
/** Friday evening: Paul reads the feed for the last time. */
const FRIDAY = new Date('2026-12-25T17:00:00.000Z');
const MONDAY = new Date('2026-12-28T08:00:00.000Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('Live Feed reading mark and away summary (integration)', () => {
    let dataSource: DataSource;
    let activityLogs: ActivityLogRepository;
    let feed: FeedService;
    let readState: FeedReadStateService;
    let away: FeedAwaySummaryService;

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
        activityLogs = new ActivityLogRepository(dataSource.getRepository(ActivityLog));
        const agents = new AgentRepository(dataSource.getRepository(Agent));
        const states = new FeedReadStateRepository(dataSource.getRepository(FeedReadState));
        feed = new FeedService(activityLogs, agents);
        readState = new FeedReadStateService(states, activityLogs);
        away = new FeedAwaySummaryService(states, activityLogs, agents);
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.getRepository(ActivityLog).clear();
        await dataSource.getRepository(FeedReadState).clear();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    function seed(at: Date, overrides: Partial<ActivityLog> = {}): Promise<ActivityLog> {
        const repository = dataSource.getRepository(ActivityLog);
        return repository.save(
            repository.create({
                userId: USER,
                tenantId: TENANT,
                organizationId: null,
                actionType: ActivityActionType.AGENT_RUN_TRIGGERED,
                action: 'agent_run_triggered',
                status: ActivityStatus.COMPLETED,
                summary: 'something happened',
                createdAt: at,
                ...overrides,
            } as Partial<ActivityLog>),
        );
    }

    /** One entry Paul has read, and his visit on Friday. */
    async function readOnFriday(scope = PERSONAL): Promise<ActivityLog> {
        const seen = await seed(new Date(FRIDAY.getTime() - MINUTE), {
            organizationId: scope.organizationId,
        });
        await readState.markSeen(USER, scope, { upToActivityId: seen.id }, FRIDAY);
        return seen;
    }

    it('counts nothing as new for a person who never opened the feed', async () => {
        await seed(FRIDAY);
        await expect(readState.getSeen(USER, PERSONAL, MONDAY)).resolves.toEqual({
            unseenCount: 0,
            lastSeenAt: null,
            lastSeenEntryId: null,
        });
    });

    it('counts what is newer than the mark, without what the person did themself', async () => {
        const seen = await readOnFriday();
        await seed(new Date(FRIDAY.getTime() + MINUTE));
        await seed(new Date(FRIDAY.getTime() + 2 * MINUTE), { actorKind: 'user' });
        await seed(new Date(FRIDAY.getTime() + 3 * MINUTE), {
            actionType: ActivityActionType.TASK_CREATED,
        });
        await seed(new Date(FRIDAY.getTime() + 4 * MINUTE), {
            actionType: ActivityActionType.TASK_CREATED,
            actorKind: 'agent',
            actorAgentId: AGENT,
        });

        await expect(readState.getSeen(USER, PERSONAL, MONDAY)).resolves.toEqual({
            unseenCount: 2,
            lastSeenAt: seen.createdAt.toISOString(),
            lastSeenEntryId: seen.id,
        });
    });

    it('moves the mark forward only, by entry and by moment', async () => {
        const seen = await readOnFriday();
        const newer = await seed(new Date(FRIDAY.getTime() + MINUTE));
        await seed(new Date(FRIDAY.getTime() + 2 * MINUTE));

        const moved = await readState.markSeen(USER, PERSONAL, { upToActivityId: newer.id });
        expect(moved).toMatchObject({ unseenCount: 1, lastSeenEntryId: newer.id });

        const back = await readState.markSeen(USER, PERSONAL, { upToActivityId: seen.id });
        expect(back).toEqual(moved);
        const before = await readState.markSeen(USER, PERSONAL, {
            upToCreatedAt: FRIDAY.toISOString(),
        });
        expect(before).toEqual(moved);

        const all = await readState.markSeen(USER, PERSONAL, {
            upToCreatedAt: MONDAY.toISOString(),
        });
        expect(all.unseenCount).toBe(0);
    });

    it('leaves nothing unseen behind a row the database itself timestamped', async () => {
        const repository = dataSource.getRepository(ActivityLog);
        const row = await repository.save(
            repository.create({
                userId: USER,
                tenantId: TENANT,
                organizationId: null,
                actionType: ActivityActionType.AGENT_RUN_TRIGGERED,
                action: 'agent_run_triggered',
                status: ActivityStatus.COMPLETED,
                summary: 'stored with whole seconds',
            } as Partial<ActivityLog>),
        );
        const marked = await readState.markSeen(USER, PERSONAL, { upToActivityId: row.id });
        expect(marked).toMatchObject({ unseenCount: 0, lastSeenEntryId: row.id });
    });

    it('keeps one mark per scope and never reads another person’s record', async () => {
        await readOnFriday();
        await readOnFriday(COMPANY);
        await seed(new Date(FRIDAY.getTime() + MINUTE), { organizationId: ORG });
        const foreign = await seed(new Date(FRIDAY.getTime() + 2 * MINUTE), { userId: OTHER_USER });

        expect((await readState.getSeen(USER, PERSONAL, MONDAY)).unseenCount).toBe(0);
        expect((await readState.getSeen(USER, COMPANY, MONDAY)).unseenCount).toBe(1);

        const before = await readState.getSeen(USER, COMPANY, MONDAY);
        await readState.markSeen(USER, COMPANY, { upToActivityId: foreign.id }, MONDAY);
        await expect(readState.getSeen(USER, COMPANY, MONDAY)).resolves.toEqual(before);
    });

    it('sums up an absence, and its window lists exactly the counted entries', async () => {
        await readOnFriday();
        const counted = [
            await seed(new Date(FRIDAY.getTime() + 5 * MINUTE), {
                actorKind: 'agent',
                actorAgentId: AGENT,
                actorLabel: 'Ivy',
            }),
            await seed(new Date(FRIDAY.getTime() + 6 * MINUTE), { status: ActivityStatus.FAILED }),
            await seed(new Date(FRIDAY.getTime() + 7 * MINUTE), {
                actionType: ActivityActionType.INBOX_ITEM_CREATED,
            }),
        ];
        await seed(new Date(FRIDAY.getTime() + 8 * MINUTE), { actorKind: 'user' });

        const response = await away.getSummary(USER, PERSONAL, MONDAY);
        if (response.state !== 'ready') throw new Error(`Expected a summary: ${response.state}`);
        const { summary } = response;
        expect(summary).toMatchObject({
            awayForMs: MONDAY.getTime() - FRIDAY.getTime(),
            total: 3,
            byKind: { work: 1, decision: 1, delivery: 0, problem: 1, system: 0 },
            failures: 1,
            truncatedToWindow: false,
            truncatedToScanCap: false,
            otherActorCount: 0,
        });
        expect(summary.topActors).toEqual([
            expect.objectContaining({ agentId: AGENT, label: 'Ivy', count: 1 }),
        ]);

        // Later activity must not slip into the numbers the card shows.
        await seed(new Date(FRIDAY.getTime() + 9 * MINUTE));
        const page = await feed.getPage(USER, PERSONAL, { window: summary.window }, MONDAY);
        const listed = page.items.map((entry) => entry.id).sort();
        expect(listed).toEqual(counted.map((row) => row.id).sort());
        const failed = await feed.getPage(
            USER,
            PERSONAL,
            { window: summary.window, kinds: ['problem'] },
            MONDAY,
        );
        expect(failed.items).toHaveLength(1);
        await expect(
            feed.getPage(USER, PERSONAL, { window: 'nonsense' }, MONDAY),
        ).rejects.toBeInstanceOf(FeedInvalidCursorError);
    });

    it('lists for an agent exactly what the summary counted for it', async () => {
        await readOnFriday();
        const byIvy = { actorKind: 'agent', actorAgentId: AGENT, actorLabel: 'Ivy' } as const;
        const own = await seed(new Date(FRIDAY.getTime() + 5 * MINUTE), byIvy);
        // Another app changed the agent: about Ivy, but not done by Ivy.
        await seed(new Date(FRIDAY.getTime() + 6 * MINUTE), {
            actionType: ActivityActionType.INTEGRATION_WRITE,
            actorKind: 'external',
            details: { resourceId: AGENT },
        });

        const response = await away.getSummary(USER, PERSONAL, MONDAY);
        if (response.state !== 'ready') throw new Error(`Expected a summary: ${response.state}`);
        expect(response.summary.topActors).toEqual([
            expect.objectContaining({ agentId: AGENT, count: 1 }),
        ]);

        const query = { agentIds: [AGENT] };
        const window = response.summary.window;
        const counted = await feed.getPage(USER, PERSONAL, { ...query, window }, MONDAY);
        expect(counted.items.map((entry) => entry.id)).toEqual([own.id]);
        const everything = await feed.getPage(USER, PERSONAL, query, MONDAY);
        expect(everything.items).toHaveLength(2);
    });

    it('stays silent under 30 minutes, without news, and after it was dismissed', async () => {
        await readOnFriday();
        const early = new Date(FRIDAY.getTime() + 29 * MINUTE);
        const late = new Date(FRIDAY.getTime() + 31 * MINUTE);
        await expect(away.getSummary(USER, PERSONAL, late)).resolves.toEqual({ state: 'none' });

        await seed(new Date(FRIDAY.getTime() + MINUTE));
        await expect(away.getSummary(USER, PERSONAL, early)).resolves.toEqual({ state: 'none' });
        expect((await away.getSummary(USER, PERSONAL, late)).state).toBe('ready');

        await readState.dismissAwaySummary(USER, PERSONAL, late);
        await expect(away.getSummary(USER, PERSONAL, late)).resolves.toEqual({ state: 'none' });
        expect((await readState.getSeen(USER, PERSONAL, late)).unseenCount).toBe(1);

        await seed(new Date(late.getTime() + MINUTE));
        const nextAbsence = await away.getSummary(USER, PERSONAL, MONDAY);
        expect(nextAbsence).toMatchObject({ state: 'ready', summary: { total: 1 } });
    });

    it('looks back 7 days and counts the newest 1,000 entries at most', async () => {
        await readOnFriday();
        const threeWeeksLater = new Date(FRIDAY.getTime() + 21 * DAY);
        await seed(new Date(FRIDAY.getTime() + DAY));
        await seed(new Date(threeWeeksLater.getTime() - DAY));
        const scan = jest.spyOn(activityLogs, 'scanFeedRows');

        const response = await away.getSummary(USER, PERSONAL, threeWeeksLater);
        expect(response).toMatchObject({
            state: 'ready',
            summary: { total: 1, truncatedToWindow: true, awayForMs: 21 * DAY },
        });
        expect(scan.mock.calls[0][0]).toMatchObject({ limit: FEED_AWAY_SCAN_MAX });

        const read = await activityLogs.scanFeedRows(
            { userId: USER, since: FRIDAY, limit: 1 },
            PERSONAL,
        );
        expect(read).toMatchObject({ hasMore: true, rows: [expect.anything()] });
    });

    it('says so when the counts fail or take longer than 3 seconds', async () => {
        await readOnFriday();
        await seed(new Date(FRIDAY.getTime() + MINUTE));
        const awayForMs = MONDAY.getTime() - FRIDAY.getTime();
        const scan = jest.spyOn(activityLogs, 'scanFeedRows');

        scan.mockRejectedValueOnce(new Error('database busy'));
        await expect(away.getSummary(USER, PERSONAL, MONDAY)).resolves.toEqual({
            state: 'failed',
            awayForMs,
        });

        let started: () => void = () => undefined;
        const scanning = new Promise<void>((resolve) => {
            started = resolve;
        });
        scan.mockImplementationOnce(() => {
            started();
            return new Promise(() => undefined);
        });
        jest.useFakeTimers({
            doNotFake: ['Date', 'nextTick', 'setImmediate', 'queueMicrotask'],
        });
        const slow = away.getSummary(USER, PERSONAL, MONDAY);
        await scanning;
        await jest.advanceTimersByTimeAsync(FEED_AWAY_BUDGET_MS);
        await expect(slow).resolves.toEqual({ state: 'failed', awayForMs });
    });
});
