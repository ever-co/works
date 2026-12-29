import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/_entities-inventory';
import { WorkRepository } from '../database/repositories/work.repository';
import type { CommunityPrState } from '../entities/types';
import { User } from '../entities/user.entity';
import { Work } from '../entities/work.entity';
import { CommunityPrProcessorService } from './community-pr-processor.service';

const WORK_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EDITED_AT = new Date('2026-01-10T08:00:00.000Z');

const HANDLED: CommunityPrState = {
    repository: 'acme/tools',
    processedPrNumbers: [7],
    processedPrs: [{ number: 7, updatedAt: '2026-01-09T08:00:00Z', outcome: 'applied' }],
    lastProcessedAt: '2026-01-09T09:00:00.000Z',
    totalItemsAdded: 3,
    lastError: 'An older problem',
};

describe('What the owner of a Work can know about its community pull requests', () => {
    let dataSource: DataSource;
    let works: WorkRepository;
    let service: CommunityPrProcessorService;
    const git = { listPullRequests: jest.fn() };
    const previousSetting = process.env.COMMUNITY_PR_AUTO_APPLY;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        works = new WorkRepository(dataSource.getRepository(Work));
        const users = dataSource.getRepository(User);
        await users.save(
            users.create({ id: OWNER_ID, username: 'marie', slug: 'marie', email: null }),
        );
        const lock = {
            runExclusive: async (_key: string, check: () => Promise<number>) => ({
                acquired: true,
                result: await check(),
            }),
        };
        service = new CommunityPrProcessorService(
            git as never,
            {} as never,
            works,
            {} as never,
            lock as never,
        );
    });

    afterAll(async () => {
        await dataSource.destroy();
        if (previousSetting === undefined) delete process.env.COMMUNITY_PR_AUTO_APPLY;
        else process.env.COMMUNITY_PR_AUTO_APPLY = previousSetting;
    });

    beforeEach(async () => {
        process.env.COMMUNITY_PR_AUTO_APPLY = 'true';
        git.listPullRequests.mockReset().mockResolvedValue([]);
        await dataSource.query('DELETE FROM "works"');
    });

    async function savedWork(communityPrState?: CommunityPrState): Promise<Work> {
        const rows = dataSource.getRepository(Work);
        await rows.save(
            rows.create({
                id: WORK_ID,
                name: 'Tools',
                slug: 'tools',
                description: '',
                userId: OWNER_ID,
                owner: 'acme',
                gitProvider: 'github',
                communityPrEnabled: true,
                communityPrState,
                updatedAt: EDITED_AT,
            } as Partial<Work>),
        );
        return works.findById(WORK_ID);
    }

    async function statusNow() {
        return service.statusOf(await works.findById(WORK_ID));
    }

    it('says so when nothing was checked yet, and when this installation adds nothing', async () => {
        process.env.COMMUNITY_PR_AUTO_APPLY = 'false';
        await savedWork();

        expect(await statusNow()).toEqual({
            repository: 'acme/tools',
            lastCheckedAt: null,
            totalItemsAdded: 0,
            problem: null,
            isApplyingOn: false,
        });
    });

    it('notes a check that found nothing new, and keeps what was handled before', async () => {
        const work = await savedWork(HANDLED);
        const startedAt = Date.now();

        await service.processWork(work);

        const status = await statusNow();
        expect(Date.parse(status.lastCheckedAt)).toBeGreaterThanOrEqual(startedAt);
        expect(status).toMatchObject({ totalItemsAdded: 3, problem: null, isApplyingOn: true });
        const after = await works.findById(WORK_ID);
        expect(after.communityPrState).toMatchObject({
            processedPrNumbers: [7],
            processedPrs: HANDLED.processedPrs,
            lastProcessedAt: HANDLED.lastProcessedAt,
        });
        expect(after.updatedAt).toEqual(work.updatedAt);
    });

    it('notes what stopped a check, without the ids an error can carry', async () => {
        const work = await savedWork(HANDLED);
        const refusal = new Error(`No connected account found for user ${OWNER_ID}`);
        git.listPullRequests.mockRejectedValue(refusal);

        await expect(service.processWork(work)).rejects.toThrow(refusal);

        const status = await statusNow();
        expect(status.lastCheckedAt).not.toBe(HANDLED.lastProcessedAt);
        expect(status.problem).toEqual({ reason: 'git_connection', message: null });
    });

    it('saves what stopped a check without the key an answer repeats', async () => {
        const work = await savedWork();
        git.listPullRequests.mockRejectedValue(new Error('Refused: Bearer abc123def456'));

        await expect(service.processWork(work)).rejects.toThrow('Refused');

        const { communityPrState } = await works.findById(WORK_ID);
        expect(communityPrState.lastError).toBe('Refused: Bearer [redacted secret]');
    });

    it.each([
        ['Not Found - https://docs.github.com/rest', 'repository_access', null],
        ['insufficient_quota', 'ai_credits', null],
        ['429 Too Many Requests', 'ai_credits', null],
        ['Incorrect API key provided', 'ai_provider', null],
        ['The model answered nothing', 'unknown', 'The model answered nothing'],
        ['Refused: Bearer abc123def456', 'unknown', 'Refused: Bearer [redacted secret]'],
    ])('explains "%s"', async (lastError, reason, message) => {
        await savedWork({ ...HANDLED, lastError });

        expect((await statusNow()).problem).toEqual({ reason, message });
    });
});
