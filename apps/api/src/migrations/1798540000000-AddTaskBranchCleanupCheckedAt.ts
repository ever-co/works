import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'tasks';
const COLUMN = 'branchCleanupCheckedAt';

/**
 * `tasks.branchCleanupCheckedAt`: when the nightly branch clean-up last looked at a Task's
 * branches and left one in place.
 *
 * The clean-up takes 200 Tasks a night and keeps every branch that holds unmerged commits, so the
 * same kept branches could take all 200 places every night and no other branch would ever be
 * looked at. `TaskRepository.findBranchCleanupCandidates` takes the ones looked at longest ago
 * first. NULL on every existing row: not looked at yet, which comes first.
 *
 * Additive and idempotent (guarded); `down` drops the column. A plain ALTER on every database, as
 * in `AddUserLocale`: `addColumn` rebuilds the whole table on SQLite, which can delete every row
 * that points at a Task.
 */
export class AddTaskBranchCleanupCheckedAt1798540000000 implements MigrationInterface {
    name = 'AddTaskBranchCleanupCheckedAt1798540000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table || table.findColumnByName(COLUMN)) return;
        const { driver } = queryRunner.connection;
        const dateType = driver.normalizeType({ type: Date });
        await queryRunner.query(
            `ALTER TABLE ${driver.escape(TABLE)} ADD COLUMN ${driver.escape(COLUMN)} ${dateType} NULL`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table?.findColumnByName(COLUMN)) return;
        const { driver } = queryRunner.connection;
        await queryRunner.query(
            `ALTER TABLE ${driver.escape(TABLE)} DROP COLUMN ${driver.escape(COLUMN)}`,
        );
    }
}
