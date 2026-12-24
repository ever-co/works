import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'tasks';
const COLUMN = 'mergedBranchPendingSince';

/**
 * `tasks.mergedBranchPendingSince`: since when a merged branch of a Task waits for the nightly
 * clean-up.
 *
 * NULL on every existing row, on purpose: the clean-up deletes merged branches only from here on,
 * and the ones merged earlier stay until someone deletes them.
 *
 * Additive and idempotent (guarded); `down` drops the column. A plain ALTER on every database, as
 * in `AddTaskBranchCleanupCheckedAt`.
 */
export class AddTaskMergedBranchPendingSince1798580000000 implements MigrationInterface {
    name = 'AddTaskMergedBranchPendingSince1798580000000';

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
