import { DataSource } from 'typeorm';
import { IngestedEvent } from '../../entities/ingested-event.entity';
import { IngestedEventRepository, MAX_DRAIN_OWNERS } from '../ingested-event.repository';

const DAY = 24 * 3_600_000;
const TODAY = Date.now();
const LAST_MONTH = TODAY - 30 * DAY;

describe('the owners of a drain batch (better-sqlite3)', () => {
    let dataSource: DataSource;
    let repository: IngestedEventRepository;

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [IngestedEvent],
            synchronize: true,
        });
        await dataSource.initialize();
        repository = new IngestedEventRepository(dataSource.getRepository(IngestedEvent));
    });

    afterEach(() => dataSource.destroy());

    async function land(userId: string, at: number, isHistory: boolean): Promise<void> {
        await repository.createIfNew({
            userId,
            source: 'tracker-connector',
            sourceEventId: `${userId}-${at}`,
            kind: 'tracker.issue',
            occurredAt: new Date(at),
            payload: {},
            isHistory,
        });
    }

    it('lets a new item in although many people have older items waiting', async () => {
        for (let nr = 0; nr < MAX_DRAIN_OWNERS; nr += 1) {
            await land(`history-${nr}`, LAST_MONTH + nr, true);
        }
        await land('mara', TODAY, false);

        const [first, ...others] = await repository.findUnprocessed(50);

        expect(first.userId).toBe('mara');
        expect(others).toHaveLength(MAX_DRAIN_OWNERS - 1);
    });
});
