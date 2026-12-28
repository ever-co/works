import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * My Decisions — `inbox_items.archivedReason` (AW-03 FR-49).
 *
 * Entity: `packages/agent/src/entities/inbox-item.entity.ts`.
 *
 * How a decision was put aside: by its owner (`user`, `bulk`), or by the
 * clean-up that archives a decision whose run was cancelled and whose Task was
 * deleted (`source-gone`). The Archived tab says so, and the clean-up reads it
 * to leave alone what a person brought back.
 *
 * Additive and nullable, no index and no backfill: an existing item reads
 * NULL ("not recorded"). Guarded so a partially applied database converges.
 * Portable `TableColumn` DDL for PostgreSQL, MySQL and SQLite.
 */
export class AddInboxItemArchivedReason1798740000000 implements MigrationInterface {
    name = 'AddInboxItemArchivedReason1798740000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const items = await queryRunner.getTable('inbox_items');
        if (items && !items.findColumnByName('archivedReason')) {
            await queryRunner.addColumn(
                'inbox_items',
                new TableColumn({
                    name: 'archivedReason',
                    type: 'varchar',
                    length: '32',
                    isNullable: true,
                }),
            );
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const items = await queryRunner.getTable('inbox_items');
        if (items?.findColumnByName('archivedReason')) {
            await queryRunner.dropColumn('inbox_items', 'archivedReason');
        }
    }
}
