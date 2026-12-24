import type { EntityManager } from 'typeorm';
import { databaseClockOffsetMs } from './database-clock';

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;

function managerOf(type: string, msFromServer: number) {
    const query = jest.fn(async () => [{ stored_now: new Date(Date.now() + msFromServer) }]);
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
        ['postgres', 'Kathmandu', -5.75],
    ])('measures a %s database in UTC from a server in %s', async (type, _place, hours) => {
        const { manager } = managerOf(type, hours * HOUR);

        await expect(databaseClockOffsetMs(manager)).resolves.toBe(hours * HOUR);
    });

    it.each([-90, 0, 90])(
        'is 0 in one time zone, also with clocks %s seconds apart',
        async (seconds) => {
            const { manager } = managerOf('postgres', seconds * SECOND);

            const offset = await databaseClockOffsetMs(manager);

            expect(Math.abs(offset)).toBe(0);
        },
    );

    it('asks nothing on SQLite, which keeps UTC and is read as UTC', async () => {
        const { manager, query } = managerOf('better-sqlite3', -7 * HOUR);

        await expect(databaseClockOffsetMs(manager)).resolves.toBe(0);
        expect(query).not.toHaveBeenCalled();
    });

    it('reads a missing manager as no difference', async () => {
        await expect(databaseClockOffsetMs(undefined)).resolves.toBe(0);
    });
});
