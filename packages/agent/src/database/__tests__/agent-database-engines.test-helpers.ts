import type { DataSourceOptions } from 'typeorm';
import { ENTITIES } from '../_entities-inventory';

export interface AgentTestDatabaseEngine {
    name: string;
    options: DataSourceOptions;
}

const POSTGRES_URL_VARIABLE = 'EVER_WORKS_POSTGRES_RACE_TEST_URL';

/**
 * The schema is dropped on every run, so only a database whose name says it
 * is a test database is accepted.
 */
function assertDedicatedTestDatabase(url: string): void {
    const databaseName = decodeURIComponent(new URL(url).pathname.slice(1)).toLowerCase();
    const isTestDatabase = /(^|[-_])test($|[-_])/.test(databaseName);
    if (!isTestDatabase) {
        throw new Error(
            `${POSTGRES_URL_VARIABLE} must point to a dedicated database whose name contains "test"`,
        );
    }
}

/**
 * The engines a real-database spec runs on: SQLite in memory always, and
 * PostgreSQL when `EVER_WORKS_POSTGRES_RACE_TEST_URL` names a dedicated test
 * database. Each spec drops the PostgreSQL schema, so run the specs that use
 * it one at a time (`--runInBand`).
 */
export function agentTestDatabaseEngines(): AgentTestDatabaseEngine[] {
    const engines: AgentTestDatabaseEngine[] = [
        {
            name: 'SQLite',
            options: {
                type: 'better-sqlite3',
                database: ':memory:',
                entities: ENTITIES,
                synchronize: true,
            },
        },
    ];
    const postgresUrl = process.env[POSTGRES_URL_VARIABLE];
    if (!postgresUrl) return engines;
    assertDedicatedTestDatabase(postgresUrl);
    engines.push({
        name: 'PostgreSQL',
        options: {
            type: 'postgres',
            url: postgresUrl,
            entities: ENTITIES,
            synchronize: true,
            dropSchema: true,
        },
    });
    return engines;
}
