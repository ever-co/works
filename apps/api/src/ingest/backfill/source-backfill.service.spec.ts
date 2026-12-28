import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';

jest.mock('@ever-works/agent/cache', () => ({
    DistributedTaskLockService: class DistributedTaskLockService {},
}));
jest.mock('@ever-works/agent/ingest', () => ({
    EventSourcePullService: class EventSourcePullService {},
}));

import { SourceBackfillDto } from '../dto/source-backfill.dto';
import { SourceBackfillService } from './source-backfill.service';

describe('SourceBackfillService', () => {
    const READ = {
        supported: true,
        pages: 20,
        inserted: 214,
        duplicates: 12,
        rejected: 1,
        filtered: 2,
        complete: false,
        nextCursor: 'page-21',
        unreadParts: [],
    };

    let heldKeys: Set<string>;
    let sources: { backfillAbility: jest.Mock; backfillSource: jest.Mock };
    let service: SourceBackfillService;

    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-28T15:30:00.000Z'));
        heldKeys = new Set();
        const locks = {
            isLocked: async (key: string) => heldKeys.has(key),
            runExclusive: async (key: string, run: () => Promise<unknown>) => {
                if (heldKeys.has(key)) return { acquired: false };
                heldKeys.add(key);
                const result = await run();
                heldKeys.delete(key);
                return { acquired: true, result };
            },
        };
        sources = {
            backfillAbility: jest.fn().mockResolvedValue('supported'),
            backfillSource: jest.fn().mockResolvedValue(READ),
        };
        service = new SourceBackfillService(sources as never, locks as never);
    });

    afterEach(() => jest.useRealTimers());

    it("reads whole days of the caller's own source and hands the position back", async () => {
        const answer = await service.run('tom', 'jira-connector', { days: 90 });

        expect(sources.backfillSource).toHaveBeenCalledWith('tom', 'jira-connector', {
            since: '2026-09-29T00:00:00.000Z',
            cursor: undefined,
        });
        expect(answer).toEqual({
            inserted: 214,
            duplicates: 12,
            leftOut: 3,
            complete: false,
            nextCursor: 'page-21',
        });
    });

    it('names the parts of the source that could not be read', async () => {
        const unreadParts = [{ part: 'Orders', reason: 'permission_missing' }];
        sources.backfillSource.mockResolvedValue({ ...READ, unreadParts });

        const answer = await service.run('tom', 'notion-connector', { days: 7 });

        expect(answer.unreadParts).toEqual(unreadParts);
    });

    it('refuses a second run for the same person and source, and only for them', async () => {
        let finish: (read: typeof READ) => void = () => undefined;
        const firstRead = new Promise<typeof READ>((resolve) => {
            finish = resolve;
        });
        sources.backfillSource.mockReturnValueOnce(firstRead);
        const first = service.run('tom', 'jira-connector', { days: 7 });
        await jest.advanceTimersByTimeAsync(0);

        await expect(service.run('tom', 'jira-connector', { days: 7 })).rejects.toMatchObject({
            status: 409,
            response: { code: 'source_backfill_running' },
        });
        expect(await service.support('tom', 'jira-connector')).toEqual({
            supported: true,
            running: true,
        });
        await expect(service.run('mara', 'jira-connector', { days: 7 })).resolves.toBeDefined();

        finish(READ);
        await expect(first).resolves.toMatchObject({ inserted: 214 });
        expect((await service.support('tom', 'jira-connector')).running).toBe(false);
    });

    it('says that a source is not enabled, or cannot bring in older items', async () => {
        sources.backfillAbility.mockResolvedValue('not_supported');
        expect(await service.support('tom', 'slack-connector')).toEqual({
            supported: false,
            running: false,
        });
        await expect(service.run('tom', 'slack-connector', { days: 7 })).rejects.toMatchObject({
            status: 400,
            response: { code: 'source_backfill_not_supported' },
        });

        sources.backfillAbility.mockResolvedValue('not_enabled');
        const notEnabled = { status: 404, response: { code: 'source_not_enabled' } };
        await expect(service.support('tom', 'jira-connector')).rejects.toMatchObject(notEnabled);
        await expect(service.run('tom', 'jira-connector', { days: 7 })).rejects.toMatchObject(
            notEnabled,
        );
        expect(sources.backfillSource).not.toHaveBeenCalled();
    });

    it.each([
        [{ days: 30 }, true],
        [{ days: 90, cursor: 'page-21' }, true],
        [{ days: 365 }, false],
        [{ days: '30' }, false],
        [{}, false],
        [{ days: 7, cursor: '' }, false],
        [{ days: 7, cursor: 'x'.repeat(8001) }, false],
    ])('checks the body %j', (body, isValid) => {
        const errors = validateSync(plainToInstance(SourceBackfillDto, body));
        expect(errors.length === 0).toBe(isValid);
    });
});
