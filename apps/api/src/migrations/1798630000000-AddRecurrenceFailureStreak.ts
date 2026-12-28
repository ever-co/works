import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'tasks';

/**
 * Failing schedules (AW-10 FR-69, FR-71, FR-72): a recurring Task counts the fires that failed in
 * a row, so the platform can tell its owner and pause it.
 *
 * Entity: `packages/agent/src/entities/task.entity.ts`. Rule:
 * `packages/agent/src/schedules/recurring-task-failures.ts`.
 *
 * Four columns on `tasks`:
 *  1. `recurrenceFailureStreak` (int, default 0): failed fires in a row.
 *  2. `recurrenceLastError` (text): why the latest of them failed.
 *  3. `recurrenceLastFailedFireAt` (timestamp): when that fire was spawned, so one fire counts once.
 *  4. `recurrenceAutoPausedAt` (timestamp): set when the platform, not a person, paused it.
 *
 * No backfill: every existing row starts at 0 with nothing recorded, so nothing is paused or
 * announced on deploy. Portable `TableColumn` DDL with per-column guards, so a partially applied
 * database converges. `down()` drops exactly what `up()` added.
 */
export class AddRecurrenceFailureStreak1798630000000 implements MigrationInterface {
    name = 'AddRecurrenceFailureStreak1798630000000';

    private static readonly COLUMNS: readonly TableColumnOptions[] = [
        { name: 'recurrenceFailureStreak', type: 'int', isNullable: false, default: 0 },
        { name: 'recurrenceLastError', type: 'text', isNullable: true },
        { name: 'recurrenceLastFailedFireAt', type: 'timestamp', isNullable: true },
        { name: 'recurrenceAutoPausedAt', type: 'timestamp', isNullable: true },
    ];

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const column of AddRecurrenceFailureStreak1798630000000.COLUMNS) {
            // Read again each time: on sqlite every addColumn rebuilds the table.
            const table = await queryRunner.getTable(TABLE);
            if (!table) return;
            if (table.findColumnByName(column.name)) continue;
            await queryRunner.addColumn(TABLE, new TableColumn(column));
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const column of [...AddRecurrenceFailureStreak1798630000000.COLUMNS].reverse()) {
            const table = await queryRunner.getTable(TABLE);
            const existing = table?.findColumnByName(column.name);
            if (!existing) continue;
            await queryRunner.dropColumn(TABLE, existing);
        }
    }
}
