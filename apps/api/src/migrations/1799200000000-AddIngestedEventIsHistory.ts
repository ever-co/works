import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'ingested_events';
const COLUMN: TableColumnOptions = {
    name: 'isHistory',
    type: 'boolean',
    isNullable: false,
    default: false,
};

/**
 * Marks an item that a person brought in later from a connected source, on `ingested_events`.
 *
 * Entity: `packages/agent/src/entities/ingested-event.entity.ts`. Writer:
 * `EventIngestService.ingest()`, for what `EventSourcePullService.backfillSource()` reads.
 *
 * Such an item starts no trigger, files no Task and is processed after everything new. `false` on
 * every existing row: they were all read as new. No index: the few rows that wait to be processed
 * are found by `processedAt`.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddIngestedEventIsHistory1799200000000 implements MigrationInterface {
    name = 'AddIngestedEventIsHistory1799200000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        if (!table || table.findColumnByName(COLUMN.name)) return;
        await queryRunner.addColumn(TABLE, new TableColumn(COLUMN));
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const table = await queryRunner.getTable(TABLE);
        const existing = table?.findColumnByName(COLUMN.name);
        if (existing) {
            await queryRunner.dropColumn(TABLE, existing);
        }
    }
}
