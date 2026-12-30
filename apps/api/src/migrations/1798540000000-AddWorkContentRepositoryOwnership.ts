import { MigrationInterface, QueryRunner, TableColumn, type TableColumnOptions } from 'typeorm';

const TABLE = 'works';
const COLUMNS: readonly TableColumnOptions[] = [
    { name: 'dataRepositoryFullName', type: 'varchar', length: '255', isNullable: true },
    { name: 'dataRepositoryId', type: 'varchar', length: '32', isNullable: true },
    { name: 'mainRepositoryFullName', type: 'varchar', length: '255', isNullable: true },
    { name: 'mainRepositoryId', type: 'varchar', length: '32', isNullable: true },
];

/**
 * The data repository and the main repository a Work made for itself: the full name and
 * GitHub's id of each on `works`.
 *
 * Entity: `packages/agent/src/entities/work.entity.ts`. Rule:
 * `packages/agent/src/works/content-repository-ownership.ts`.
 *
 * The Work delete removed both by name (`<slug>-data`, `<slug>`, or a linked name). A person can
 * own a repository of that name the Work never made. It now needs this record, as the website
 * repository does (1798350000000-AddWorkWebsiteRepositoryOwnership).
 *
 * `NULL` on every existing row means "no record of creating it", which is the truth: nothing
 * stored tells whether the Work made a repository or was linked to it. No backfill and no
 * index: the columns are read off a Work already loaded by id.
 *
 * Guarded so a partially applied database converges. `down()` drops exactly what `up()` added.
 */
export class AddWorkContentRepositoryOwnership1798540000000 implements MigrationInterface {
    name = 'AddWorkContentRepositoryOwnership1798540000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        for (const column of COLUMNS) {
            // Read again each time: `addColumn` changes the table.
            const table = await queryRunner.getTable(TABLE);
            if (!table || table.findColumnByName(column.name)) continue;
            await queryRunner.addColumn(TABLE, new TableColumn(column));
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        for (const column of [...COLUMNS].reverse()) {
            const table = await queryRunner.getTable(TABLE);
            const existing = table?.findColumnByName(column.name);
            if (existing) {
                await queryRunner.dropColumn(TABLE, existing);
            }
        }
    }
}
