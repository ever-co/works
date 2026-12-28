import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'work_schedules';

/**
 * Home shows every schedule that stopped by itself: a Work's schedule keeps why it is paused.
 *
 * Entity: `packages/agent/src/entities/work-schedule.entity.ts`. Two columns:
 *  1. `pausedReason` (varchar 32): `person`, `failures`, `plan` or `source`.
 *  2. `pausedAt` (bigint, epoch milliseconds like its neighbours): when it was paused.
 *
 * No backfill: nobody recorded why a schedule of before was paused, so both stay NULL. Portable
 * `TableColumn` DDL with per-column guards, so a partially applied database converges. `down()`
 * drops exactly what `up()` added.
 */
export class AddWorkSchedulePauseCause1799320000000 implements MigrationInterface {
    name = 'AddWorkSchedulePauseCause1799320000000';

    private static readonly COLUMNS: readonly TableColumnOptions[] = [
        { name: 'pausedReason', type: 'varchar', length: '32', isNullable: true },
        { name: 'pausedAt', type: 'bigint', isNullable: true },
    ];

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const column of AddWorkSchedulePauseCause1799320000000.COLUMNS) {
            // Read again each time: on sqlite every addColumn rebuilds the table.
            const table = await queryRunner.getTable(TABLE);
            if (!table) return;
            if (table.findColumnByName(column.name)) continue;
            await queryRunner.addColumn(TABLE, new TableColumn(column));
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const column of [...AddWorkSchedulePauseCause1799320000000.COLUMNS].reverse()) {
            const table = await queryRunner.getTable(TABLE);
            const existing = table?.findColumnByName(column.name);
            if (!existing) continue;
            await queryRunner.dropColumn(TABLE, existing);
        }
    }
}
