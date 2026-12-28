import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

const TABLE = 'inbox_items';
const COLUMNS = ['answerEffect', 'withdrawnAnswers'] as const;

/**
 * My Decisions — `inbox_items.answerEffect` and `inbox_items.withdrawnAnswers`
 * (AW-03 FR-37 to FR-42).
 *
 * Entity: `packages/agent/src/entities/inbox-item.entity.ts`.
 *
 * `answerEffect` says what an answer did (which run it started, whether
 * something left for good), which is what decides if it can still be taken
 * back. `withdrawnAnswers` keeps every answer the owner took back.
 *
 * Additive and nullable, no index and no backfill: an item answered before this
 * reads NULL and cannot be undone. Guarded so a partially applied database
 * converges. Portable `TableColumn` DDL for PostgreSQL, MySQL and SQLite; both
 * hold JSON as `text`, which is what the entity's `simple-json` reads.
 */
export class AddInboxItemAnswerUndo1799250000000 implements MigrationInterface {
    name = 'AddInboxItemAnswerUndo1799250000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const name of COLUMNS) {
            const items = await queryRunner.getTable(TABLE);
            if (!items || items.findColumnByName(name)) continue;
            await queryRunner.addColumn(
                TABLE,
                new TableColumn({ name, type: 'text', isNullable: true }),
            );
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const name of COLUMNS) {
            const items = await queryRunner.getTable(TABLE);
            if (!items?.findColumnByName(name)) continue;
            await queryRunner.dropColumn(TABLE, name);
        }
    }
}
