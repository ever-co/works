import type { EntityManager } from 'typeorm';

/** The databases with a clock of their own. SQLite keeps UTC and is read as UTC. */
const DATABASE_SERVERS: ReadonlySet<unknown> = new Set(['postgres', 'mysql', 'mariadb']);

/**
 * How far the times the DATABASE writes lie from the server's clock, in milliseconds.
 *
 * The database fills `createdAt` and `updatedAt` in its own time zone without naming it, and the
 * server reads them as its own local time. With a server in Bangkok and a database in UTC, a row
 * made just now reads as seven hours old. Add the result to a limit that is compared with such a
 * column, and subtract it from a value read from one. Times the server writes itself need neither.
 *
 * A missing manager (unit-test mocks) reads as "no difference".
 */
export async function databaseClockOffsetMs(manager: EntityManager | undefined): Promise<number> {
    if (!manager || !DATABASE_SERVERS.has(manager.connection?.options?.type)) return 0;
    const [row] = await manager.query('SELECT LOCALTIMESTAMP(6) AS stored_now');
    return new Date(row.stored_now).getTime() - Date.now();
}
