import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'tasks';
const COLUMNS = ['branchCleanupCheckedAt', 'branchCleanupFailedAt'] as const;

/**
 * What the nightly branch clean-up remembers about a Task whose branches it left in place:
 *
 *  - `tasks.branchCleanupCheckedAt`: when it last looked. It takes 200 Tasks a night and keeps
 *    every branch that holds unmerged commits, so without this the same kept branches could take
 *    all 200 places every night. NULL on every existing row: not looked at yet, which comes first.
 *  - `tasks.branchCleanupFailedAt`: when that look failed, so that it comes back the next night
 *    and not a week later. NULL: it did not fail.
 *
 * Additive and idempotent (guarded); `down` drops the columns. A plain ALTER on every database, as
 * in `AddUserLocale`: `addColumn` rebuilds the whole table on SQLite, which can delete every row
 * that points at a Task.
 */
export class AddTaskBranchCleanupCheckedAt1798550000000 implements MigrationInterface {
    name = 'AddTaskBranchCleanupCheckedAt1798550000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table) return;
        const { driver } = queryRunner.connection;
        const dateType = driver.normalizeType({ type: Date });
        for (const column of COLUMNS) {
            if (table.findColumnByName(column)) continue;
            await queryRunner.query(
                `ALTER TABLE ${driver.escape(TABLE)} ADD COLUMN ${driver.escape(column)} ${dateType} NULL`,
            );
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table) return;
        const { driver } = queryRunner.connection;
        for (const column of COLUMNS) {
            if (!table.findColumnByName(column)) continue;
            await queryRunner.query(
                `ALTER TABLE ${driver.escape(TABLE)} DROP COLUMN ${driver.escape(column)}`,
            );
        }
    }
}
