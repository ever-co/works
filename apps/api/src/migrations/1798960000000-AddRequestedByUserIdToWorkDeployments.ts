import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

const TABLE = 'work_deployments';
const COLUMN = 'requestedByUserId';

/**
 * Who asked for a website deploy: `work_deployments.requestedByUserId`.
 *
 * A Work deploys with its owner's credentials whoever on the team asks, and
 * `triggeredByUserId` is that owner, so the row could not say which person
 * pressed Deploy.
 *
 * One nullable column without a default, an index or a backfill: `NULL` on
 * every existing row means "not known". The guard lets a database that was
 * synchronised from the entity converge; `down()` drops exactly what `up()`
 * added.
 */
export class AddRequestedByUserIdToWorkDeployments1798960000000 implements MigrationInterface {
    name = 'AddRequestedByUserIdToWorkDeployments1798960000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table || table.findColumnByName(COLUMN)) return;
        await queryRunner.addColumn(
            TABLE,
            new TableColumn({ name: COLUMN, type: 'uuid', isNullable: true }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        const existing = table?.findColumnByName(COLUMN);
        if (existing) {
            await queryRunner.dropColumn(TABLE, existing);
        }
    }
}
