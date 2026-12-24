import type { EntityManager } from 'typeorm';
import { databaseClockOffsetMs } from './database-clock';

const HOUR = 60 * 60 * 1000;

function managerOf(type: string, hoursFromServer: number) {
    const query = jest.fn(async () => [
        { stored_now: new Date(Date.now() + hoursFromServer * HOUR) },
    ]);
    return {
        query,
        manager: { connection: { options: { type } }, query } as never as EntityManager,
    };
}

describe('databaseClockOffsetMs', () => {
    it.each([
        ['postgres', 'Bangkok', -7],
        ['mysql', 'Berlin', -1],
        ['mariadb', 'New York', 5],
        ['postgres', 'the zone of the database', 0],
    ])('measures a %s database in UTC from a server in %s', async (type, _place, hours) => {
        const { manager } = managerOf(type, hours);

        const offset = await databaseClockOffsetMs(manager);

        expect(Math.abs(offset - hours * HOUR)).toBeLessThan(1000);
    });

    it('asks nothing on SQLite, which keeps UTC and is read as UTC', async () => {
        const { manager, query } = managerOf('better-sqlite3', -7);

        await expect(databaseClockOffsetMs(manager)).resolves.toBe(0);
        expect(query).not.toHaveBeenCalled();
    });

    it('reads a missing manager as no difference', async () => {
        await expect(databaseClockOffsetMs(undefined)).resolves.toBe(0);
    });
});
