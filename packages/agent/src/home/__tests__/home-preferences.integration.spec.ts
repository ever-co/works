import { DataSource, type Repository } from 'typeorm';
import { ENTITIES } from '../../database/_entities-inventory';
import { UserHomePreferenceRepository } from '../../database/repositories/user-home-preference.repository';
import { UserHomePreference } from '../../entities/user-home-preference.entity';
import { HomePreferencesService } from '../home-preferences.service';

const NINA = '11111111-1111-4111-8111-111111111111';
const TOMAS = '22222222-2222-4222-8222-222222222222';

describe('HomePreferencesService', () => {
    let dataSource: DataSource;
    let rows: Repository<UserHomePreference>;
    let service: HomePreferencesService;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = OFF');
        rows = dataSource.getRepository(UserHomePreference);
        service = new HomePreferencesService(new UserHomePreferenceRepository(rows));
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
        await rows.clear();
    });

    it('shows every block to a person who never changed anything, without writing a row', async () => {
        await expect(service.get(NINA)).resolves.toEqual({ hiddenBlocks: [] });
        await expect(rows.count()).resolves.toBe(0);
    });

    it('keeps what is hidden, and brings it back', async () => {
        await service.setHiddenBlocks(NINA, ['recentActivity', 'today']);
        await expect(service.get(NINA)).resolves.toEqual({
            hiddenBlocks: ['today', 'recentActivity'],
        });

        await service.setHiddenBlocks(NINA, []);
        await expect(service.get(NINA)).resolves.toEqual({ hiddenBlocks: [] });
        await expect(rows.count()).resolves.toBe(1);
    });

    it('leaves out a name it does not know and the counters nobody can hide', async () => {
        const saved = await service.setHiddenBlocks(NINA, [
            'today',
            'today',
            'glance',
            'composer',
            'a-block-of-tomorrow',
        ]);

        expect(saved).toEqual({ hiddenBlocks: ['today'] });
    });

    it('ignores a stored name of another version', async () => {
        await rows.insert({ userId: NINA, hiddenBlocks: ['a-block-of-tomorrow', 'thisWeek'] });

        await expect(service.get(NINA)).resolves.toEqual({ hiddenBlocks: ['thisWeek'] });
    });

    it('keeps the choice of one person away from everybody else', async () => {
        await service.setHiddenBlocks(NINA, ['thisWeek']);

        await expect(service.get(TOMAS)).resolves.toEqual({ hiddenBlocks: [] });
    });
});
