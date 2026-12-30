import { DataSource } from 'typeorm';
import { GenerateStatusType } from '../../../entities/types';
import { User } from '../../../entities/user.entity';
import { Work } from '../../../entities/work.entity';
import { WorkGenerationHistory } from '../../../entities/work-generation-history.entity';
import { ENTITIES } from '../../_entities-inventory';
import { WorkRepository } from '../work.repository';

/**
 * `WorkRepository.hasFinishedGeneration` against a real in-memory better-sqlite3 database: the
 * website create asks it whether a Work from before the website record already had a website.
 * Only a run that finished well counts, and only one of that Work.
 *
 * Every uuid below is synthetic.
 */

const WORK_A = '11111111-1111-4111-8111-111111111111';
const WORK_B = '22222222-2222-4222-8222-222222222222';
const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('WorkRepository.hasFinishedGeneration', () => {
    let dataSource: DataSource;
    let works: WorkRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
            logging: false,
        });
        await dataSource.initialize();
        works = new WorkRepository(dataSource.getRepository(Work));
        const users = dataSource.getRepository(User);
        await users.save(users.create({ id: USER_A, username: 'mara', slug: 'mara', email: null }));
        const rows = dataSource.getRepository(Work);
        await rows.save(
            [WORK_A, WORK_B].map((id) =>
                rows.create({
                    id,
                    name: `Work ${id.slice(0, 4)}`,
                    slug: `work-${id.slice(0, 4)}`,
                    description: '',
                    userId: USER_A,
                    kind: 'directory',
                } as Partial<Work>),
            ),
        );
    });

    afterAll(async () => {
        await dataSource.destroy();
    });

    beforeEach(async () => {
        await dataSource.query('DELETE FROM "work_generation_history"');
    });

    async function history(
        workId: string,
        status: GenerateStatusType,
        startedAt?: Date,
    ): Promise<void> {
        const rows = dataSource.getRepository(WorkGenerationHistory);
        const row = await rows.save(rows.create({ workId, userId: USER_A, status }));
        if (startedAt) {
            await rows.update(row.id, { createdAt: startedAt });
        }
    }

    it('answers yes once a run of the Work finished well', async () => {
        await history(WORK_A, GenerateStatusType.ERROR);
        await history(WORK_A, GenerateStatusType.GENERATED);

        await expect(works.hasFinishedGeneration(WORK_A)).resolves.toBe(true);
    });

    it('answers no for runs that are still going, failed or were cancelled', async () => {
        await history(WORK_A, GenerateStatusType.GENERATING);
        await history(WORK_A, GenerateStatusType.ERROR);
        await history(WORK_A, GenerateStatusType.CANCELLED);

        await expect(works.hasFinishedGeneration(WORK_A)).resolves.toBe(false);
    });

    it('counts only a run that started before the given moment', async () => {
        const recordSince = new Date('2026-12-09T03:00:00.000Z');
        await history(WORK_A, GenerateStatusType.GENERATED, new Date('2026-12-10T08:00:00.000Z'));

        await expect(works.hasFinishedGeneration(WORK_A, recordSince)).resolves.toBe(false);

        await history(WORK_A, GenerateStatusType.GENERATED, new Date('2026-12-08T22:00:00.000Z'));

        await expect(works.hasFinishedGeneration(WORK_A, recordSince)).resolves.toBe(true);
    });

    it('answers no when only another Work has a finished run', async () => {
        await history(WORK_B, GenerateStatusType.GENERATED);

        await expect(works.hasFinishedGeneration(WORK_A)).resolves.toBe(false);
    });
});
