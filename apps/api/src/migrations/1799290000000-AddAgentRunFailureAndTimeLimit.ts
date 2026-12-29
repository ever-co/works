import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const COLUMNS: ReadonlyArray<{ table: string; column: TableColumnOptions }> = [
    {
        table: 'agent_runs',
        column: { name: 'failureCode', type: 'varchar', length: '24', isNullable: true },
    },
    {
        table: 'agent_runs',
        column: { name: 'effectiveTimeoutSeconds', type: 'int', isNullable: true },
    },
    {
        table: 'agents',
        column: { name: 'maxRunDurationSeconds', type: 'int', isNullable: true },
    },
];

/**
 * AW-09 FR-37 to FR-42: why a run failed, the time limit it ran under, and an
 * Agent's own time limit.
 *
 * Entities: `packages/agent/src/entities/{agent-run,agent}.entity.ts`.
 *
 * `NULL` on every existing row. On a run it means that no reason and no limit
 * were kept, on an Agent that the deployment's limit applies. No backfill: an
 * old run's reason can only be guessed. No index: a reason is only looked for
 * among one person's runs of one period, which have their own index.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what
 * `up()` added.
 */
export class AddAgentRunFailureAndTimeLimit1799290000000 implements MigrationInterface {
    name = 'AddAgentRunFailureAndTimeLimit1799290000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const { table: tableName, column } of COLUMNS) {
            const table = await queryRunner.getTable(tableName);
            if (!table || table.findColumnByName(column.name)) continue;
            await queryRunner.addColumn(tableName, new TableColumn(column));
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const { table: tableName, column } of [...COLUMNS].reverse()) {
            const table = await queryRunner.getTable(tableName);
            const existing = table?.findColumnByName(column.name);
            if (existing) {
                await queryRunner.dropColumn(tableName, existing);
            }
        }
    }
}
