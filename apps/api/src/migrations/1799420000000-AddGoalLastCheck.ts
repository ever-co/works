import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'goals';

const COLUMNS: readonly TableColumnOptions[] = [
    { name: 'lastCheckedAt', type: 'timestamp', isNullable: true },
    { name: 'lastCheckError', type: 'varchar', length: '32', isNullable: true },
    { name: 'failedChecks', type: 'int', isNullable: false, default: 0 },
];

/**
 * When the number of a Goal was last read, why the last check failed, and how many failed in a row.
 *
 * Entity: `packages/agent/src/entities/goal.entity.ts`.
 *
 * `NULL` and 0 on every existing row: nothing is known about its earlier checks, and the next one
 * fills them in. No index: the columns are only read together with their Goal.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddGoalLastCheck1799420000000 implements MigrationInterface {
    name = 'AddGoalLastCheck1799420000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const column of COLUMNS) {
            const table = await queryRunner.getTable(TABLE);
            if (!table || table.findColumnByName(column.name)) continue;
            await queryRunner.addColumn(TABLE, new TableColumn(column));
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const column of [...COLUMNS].reverse()) {
            const table = await queryRunner.getTable(TABLE);
            const existing = table?.findColumnByName(column.name);
            if (existing) await queryRunner.dropColumn(TABLE, existing);
        }
    }
}
